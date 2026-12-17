import { careShortDay, careStamp } from "@/modules/pr-care/lib/care-time";
import {
  CARE_ORG,
  careItemKind,
  careWaitDetail,
  type CareChannelOutcome,
  type CareDecisionItem,
  type CareLanePlan,
  type CareOpenedCard,
  type CarePr,
  type CareResult,
  type CareState
} from "@/modules/pr-care/lib/domain";
import { careJiraUrl } from "@/modules/pr-care/lib/jira";

export type CareDmButton = { text: string; url: string };
export type CareDmMessage = { text: string; buttons: CareDmButton[] };
export type CareDm = { main: CareDmMessage; thread: CareDmMessage[]; changed: boolean };

export type CareDmInput = {
  prs: readonly CarePr[];
  /** State before and after the round: tells a new decision from one already waiting. */
  before: CareState;
  after: CareState;
  results: ReadonlyMap<string, CareResult>;
  lanes: CareLanePlan | null;
  laneDaily: boolean;
  channel: CareChannelOutcome | null;
  /** Jira cards opened since the last DM. */
  cards?: readonly CareOpenedCard[];
  notes: readonly string[];
  baseUrl: string;
  now: Date;
};

const TEAM: Record<string, string> = { gdc: "GDC", justracker: "JusTracker", other: "outro" };

function cell(text: string): string {
  return text.replace(/\|/g, "\\|").replace(/\s+/g, " ").trim();
}

function prLink(pr: Pick<CarePr, "key" | "url">): string {
  return `[${pr.key}](${pr.url})`;
}

function decideUrl(baseUrl: string, pr: Pick<CarePr, "repo" | "number">, ids: readonly string[]): string {
  return `${baseUrl}/prs/decisoes?repo=${encodeURIComponent(pr.repo)}&pr=${pr.number}&ids=${ids.join(",")}`;
}

function fixed(result: CareResult | undefined): boolean {
  return Boolean(
    result &&
      (result.commits.length > 0 || result.pushed || result.conflict === "resolved" || result.ci === "fixed" || result.ci === "rerun")
  );
}

function waitingDetail(pr: CarePr, result: CareResult | undefined): string {
  if (result?.waiting) {
    return result.waiting;
  }
  const parts: string[] = [];
  if (pr.mergeable === "CONFLICTING") {
    parts.push("conflito com a base");
  }
  if (pr.checks.failed > 0) {
    parts.push(`CI com falha (${pr.checks.failures.join(", ")})`);
  } else if (pr.checks.pending > 0) {
    parts.push("CI rodando");
  }
  if (pr.review !== "APPROVED") {
    const asked = pr.requestedReviewers.filter(Boolean);
    parts.push(
      pr.review === "CHANGES_REQUESTED" ? "mudanças pedidas no review" : asked.length > 0 ? `review de ${asked.join(", ")}` : "review"
    );
  }
  if (pr.openComments.length > 0) {
    parts.push(`${pr.openComments.length} comentário(s) em aberto`);
  }
  if (pr.newConversation.length > 0) {
    parts.push("comentário novo na conversa");
  }
  if (pr.context === null) {
    parts.push(pr.ft ? "contexto a confirmar no Jira" : "sem FT");
  }
  return parts.join("; ") || "a confirmar";
}

function itemTaskLine(item: CareDecisionItem): string {
  return (item.task ?? item.what).replace(/\s+/g, " ").trim();
}

/** Owner decisions/actions open in pr-flow via the main Decidir/Fazer buttons — no long thread dump. */

function pushPrButtons(
  buttons: CareDmButton[],
  baseUrl: string,
  pr: Pick<CarePr, "repo" | "number">,
  decisions: readonly CareDecisionItem[],
  manuals: readonly CareDecisionItem[]
): void {
  if (decisions.length > 0) {
    buttons.push({
      text: `Decidir ${pr.repo}#${pr.number} (${decisions.length})`.slice(0, 75),
      url: decideUrl(baseUrl, pr, decisions.map((item) => item.id))
    });
  }
  if (manuals.length > 0) {
    buttons.push({
      text: `Fazer ${pr.repo}#${pr.number} (${manuals.length})`.slice(0, 75),
      url: decideUrl(baseUrl, pr, manuals.map((item) => item.id))
    });
  }
}

/**
 * The owner DM of a round: a table with every open PR and Decidir/Fazer buttons.
 * Decision detail lives in `/prs/decisoes` — the DM only links there. Nothing changed → idle line.
 */
export function buildCareDm(input: CareDmInput): CareDm {
  const { prs, before, after, results, baseUrl, now } = input;
  type Row = { rank: number; line: string };
  const rows: Row[] = [];
  const thread: CareDmMessage[] = [];
  const buttons: CareDmButton[] = [];
  const openManualLines: string[] = [];
  const openWaitLines: string[] = [];
  let changed = false;
  let openDecisions = 0;
  let openActions = 0;

  for (const pr of prs) {
    const result = results.get(pr.key);
    const team = TEAM[pr.context ?? ""] ?? "?";
    const ft = pr.ft ?? "—";
    const row = (rank: number, situation: string, detail: string) =>
      rows.push({ rank, line: `| ${situation} | ${prLink(pr)} | ${team} | ${ft} | ${cell(detail)} |` });

    const previousIds = new Set((before.prs[pr.key]?.decisions?.items ?? []).map((item) => item.id));
    const decisionsState = after.prs[pr.key]?.decisions;
    const items = decisionsState?.items ?? [];
    const decisionItems = items.filter((item) => careItemKind(item) === "decision");
    const manualItems = items.filter((item) => careItemKind(item) === "manual");
    const waitItems = items.filter((item) => careItemKind(item) === "wait");
    const freshDecisions = decisionItems.filter((item) => !previousIds.has(item.id));
    const freshManuals = manualItems.filter((item) => !previousIds.has(item.id));
    const freshWaits = waitItems.filter((item) => !previousIds.has(item.id));
    const waitingDecisions = decisionItems.filter((item) => previousIds.has(item.id));
    const waitingManuals = manualItems.filter((item) => previousIds.has(item.id));
    const waitingWaits = waitItems.filter((item) => previousIds.has(item.id));
    const reminder = pr.pending.includes("remind_decision");
    const stillReady = pr.ready && items.length === 0 && !fixed(result);

    if (stillReady) {
      row(0, "✅ Pronto para merge", `${pr.title}; falta validar em stg, se ainda não validou`);
      changed ||= pr.pending.includes("notify_ready");
    }

    const ownerNotes: string[] = [];
    if (freshDecisions.length > 0) {
      ownerNotes.push(`${freshDecisions.length} decisão(ões) nova(s)`);
      openDecisions += freshDecisions.length;
    }
    if (freshManuals.length > 0) {
      ownerNotes.push(
        `${freshManuals.length} ação(ões) pra você: ${freshManuals.map(itemTaskLine).join("; ")}`
      );
      openActions += freshManuals.length;
    }
    if (pr.pending.includes("no_ft")) {
      ownerNotes.push("sem FT no título, na branch ou no corpo");
    }
    if (pr.pending.includes("hygiene") && !pr.titleHasFt) {
      ownerNotes.push("título sem FT");
    }
    if (pr.pending.includes("hygiene") && pr.context === "gdc" && !pr.bodyHasCard) {
      ownerNotes.push("corpo sem o link do card");
    }
    if (ownerNotes.length > 0) {
      row(1, "🙋 Precisa de você", ownerNotes.join("; "));
      changed = true;
    }
    if (waitingDecisions.length > 0) {
      const since = decisionsState?.since ? careShortDay(new Date(decisionsState.since)) : "?";
      row(2, "⏳ Esperando sua decisão", `desde ${since} (responda no próprio PR ou no botão Decidir)`);
      openDecisions += waitingDecisions.length;
      changed ||= reminder;
    }
    if (waitingManuals.length > 0) {
      row(2, "🙋 Ação sua", waitingManuals.map(itemTaskLine).join("; "));
      openActions += waitingManuals.length;
      changed ||= reminder;
    }
    if (freshWaits.length > 0 || waitingWaits.length > 0) {
      row(2, "👀 Esperando outra pessoa", [...freshWaits, ...waitingWaits].map(careWaitDetail).join("; "));
      changed ||= freshWaits.length > 0;
    }
    if (fixed(result) && result) {
      const commits = result.commits.map((commit) => `[commit](${commit.url})`).join(" ");
      row(3, "🔧 Consertei", `${result.summary || "ajustes aplicados"}${commits ? ` (${commits})` : ""}`);
      changed = true;
    }
    const closed = [...previousIds].filter((id) => !items.some((item) => item.id === id));
    if (closed.length > 0 && result && !fixed(result)) {
      row(3, "🔧 Tratei sua decisão", `${closed.join(", ")}: ${result.summary || "sem commit"}`);
      changed = true;
    }
    if (pr.draft) {
      row(4, "📝 Rascunho", "draft; só resolvo conflito e aplico decisão sua");
    }
    if (!stillReady && !pr.draft && items.length === 0 && ownerNotes.length === 0) {
      row(5, "👀 Esperando outra pessoa", waitingDetail(pr, result));
    }

    for (const command of pr.commands.filter((item) => !item.known)) {
      thread.push({ text: `Comando ${command.id} não reconhecido em ${prLink(pr)} ([comentário](${command.commentUrl})).`, buttons: [] });
      changed = true;
    }
    pushPrButtons(buttons, baseUrl, pr, decisionItems, manualItems);
    for (const item of manualItems) {
      openManualLines.push(`- ${prLink(pr)}: ${itemTaskLine(item)}`);
    }
    for (const item of waitItems) {
      openWaitLines.push(`- ${prLink(pr)}: ${careWaitDetail(item)}`);
    }
  }

  const lanes = input.lanes;
  const laneLines: string[] = [];
  for (const move of lanes?.moves ?? []) {
    const links = move.prs.map((pr) => `[${pr.pr}](${pr.url})`).join(", ");
    laneLines.push(
      move.ok === false
        ? `- ⚠️ [${move.ft}](${careJiraUrl(move.ft)}) não consegui mover de ${move.from} para ${move.to} · ${links}`
        : `- [${move.ft}](${careJiraUrl(move.ft)}) ${move.from} → ${move.to} · ${links}`
    );
    changed = true;
  }
  for (const warning of lanes?.warnings ?? []) {
    if (warning.prs.length === 0 && !input.laneDaily) {
      continue;
    }
    laneLines.push(`- ⚠️ [${warning.ft}](${careJiraUrl(warning.ft)}) ${warning.reason}`);
  }

  const marked = input.channel?.marked ?? [];
  const cards = input.cards ?? [];
  changed ||= marked.length > 0 || input.notes.length > 0 || cards.length > 0;

  const title = `**Seus PRs** · ${careStamp(now)}`;
  if (!changed) {
    const idleBlocks = [`${title} · _sem mudança desde a última rodada_`];
    if (openManualLines.length > 0) {
      idleBlocks.push(["**Ação sua**", ...openManualLines].join("\n"));
    }
    if (openWaitLines.length > 0) {
      idleBlocks.push(["**Esperando**", ...openWaitLines].join("\n"));
    }
    return { main: { text: idleBlocks.join("\n\n"), buttons }, thread: [], changed };
  }

  const blocks: string[] = [title];
  if (rows.length > 0) {
    blocks.push(
      ["| Situação | PR | Time | FT | Detalhe |", "|---|---|---|---|---|", ...rows.sort((a, b) => a.rank - b.rank).map((r) => r.line)].join("\n")
    );
  }
  const openBits: string[] = [];
  if (openDecisions > 0) {
    openBits.push(`${openDecisions} ${openDecisions === 1 ? "decisão" : "decisões"}`);
  }
  if (openActions > 0) {
    openBits.push(`${openActions} ${openActions === 1 ? "ação" : "ações"}`);
  }
  if (openBits.length > 0) {
    const buttonHint =
      openDecisions > 0 && openActions > 0
        ? "Decidir/Fazer"
        : openActions > 0
          ? "Fazer"
          : "Decidir";
    blocks.push(`🙋 **${openBits.join(", ")}** — use o botão ${buttonHint}`);
  }
  if (laneLines.length > 0) {
    blocks.push(["**Jira**", ...laneLines].join("\n"));
  }

  const open = prs.filter((pr) => pr.openComments.length > 0);
  if (open.length > 0) {
    const sections = open.map((pr) => {
      const decided = new Set((after.prs[pr.key]?.decisions?.items ?? []).map((item) => item.link));
      const lines = pr.openComments.map((comment) => {
        const who = decided.has(comment.url)
          ? "com você, ver Decisões"
          : comment.withWhom === "reviewer"
            ? `respondido, falta ${comment.author} resolver`
            : "a rotina trata na próxima rodada";
        return `- [${comment.author} em ${comment.where}](${comment.url}): ${comment.text} → ${who}`;
      });
      return [`${prLink(pr)} · ${pr.openComments.length} aberto(s)`, ...lines].join("\n");
    });
    blocks.push(["**Comentários em aberto**", ...sections].join("\n\n"));
  }

  const tail: string[] = [];
  for (const merge of marked) {
    tail.push(`🚀 **Avisei merge:** ${merge.permalink ? `[thread](${merge.permalink})` : "thread"} — ${merge.prs.join(", ")}`);
  }
  for (const partial of input.channel?.partial ?? []) {
    const missing = partial.open
      .map((ref) => {
        const [repo, number] = ref.split("#");
        return `[${ref}](https://github.com/${CARE_ORG}/${repo}/pull/${number})`;
      })
      .join(", ");
    tail.push(`⏸️ **Merge parcial:** ${partial.permalink ? `[thread](${partial.permalink})` : "thread"} — falta ${missing}`);
  }
  for (const card of cards) {
    const [repo, number] = card.prKey.split("#");
    const pr = `[${card.prKey}](https://github.com/${CARE_ORG}/${repo}/pull/${number})`;
    tail.push(`🎫 **Card aberto:** [${card.jiraKey}](${careJiraUrl(card.jiraKey)}) — ${card.summary} (${card.decisionId} de ${pr})`);
  }
  tail.push(...input.notes.map((note) => `⚠️ ${note}`));
  if (tail.length > 0) {
    blocks.push(tail.join("\n"));
  }

  return { main: { text: blocks.join("\n\n"), buttons }, thread, changed };
}
