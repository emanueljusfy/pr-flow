import { careShortDay, careStamp } from "@/modules/pr-care/lib/care-time";
import {
  CARE_ORG,
  CARE_SLACK_MESSAGE_MAX,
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

function splitMessage(text: string): string[] {
  if (text.length <= CARE_SLACK_MESSAGE_MAX) {
    return [text];
  }
  const cut = text.lastIndexOf("\n", CARE_SLACK_MESSAGE_MAX);
  const at = cut > CARE_SLACK_MESSAGE_MAX / 2 ? cut : CARE_SLACK_MESSAGE_MAX;
  return [text.slice(0, at), ...splitMessage(text.slice(at).trimStart())];
}

function decisionReply(pr: CarePr, item: CareDecisionItem, baseUrl: string): CareDmMessage[] {
  const text = [
    `**${item.id}** · ${prLink(pr)} · ${pr.ft ?? "—"}`,
    item.link ? `${item.what} ([thread](${item.link}))` : item.what,
    `**${item.manual ? "Só você consegue fazer" : "Recomendação"}:** ${item.proposal ?? "a confirmar"}`,
    item.manual
      ? `_Quando fizer, marque "Já fiz" no botão ou comente no PR: \`feito ${item.id}\`._`
      : `_Ou comente no PR: \`aceito ${item.id}\`, \`recuso ${item.id}\` ou \`${item.id}: <o que fazer>\`._`
  ].join("\n");
  const button = { text: `Decidir ${item.id} · ${pr.repo}#${pr.number}`.slice(0, 75), url: decideUrl(baseUrl, pr, [item.id]) };
  const chunks = splitMessage(text);
  return chunks.map((chunk, index) => ({ text: chunk, buttons: index === chunks.length - 1 ? [button] : [] }));
}

/**
 * The owner DM of a round: a table with every open PR, one thread reply per decision to show,
 * and a "Decidir" button per PR with open decisions. Nothing changed → one line.
 */
export function buildCareDm(input: CareDmInput): CareDm {
  const { prs, before, after, results, baseUrl, now } = input;
  type Row = { rank: number; line: string };
  const rows: Row[] = [];
  const thread: CareDmMessage[] = [];
  const buttons: CareDmButton[] = [];
  let changed = false;
  let threadDecisions = 0;

  for (const pr of prs) {
    const result = results.get(pr.key);
    const team = TEAM[pr.context ?? ""] ?? "?";
    const ft = pr.ft ?? "—";
    const row = (rank: number, situation: string, detail: string) =>
      rows.push({ rank, line: `| ${situation} | ${prLink(pr)} | ${team} | ${ft} | ${cell(detail)} |` });

    const previousIds = new Set((before.prs[pr.key]?.decisions?.items ?? []).map((item) => item.id));
    const decisions = after.prs[pr.key]?.decisions;
    const items = decisions?.items ?? [];
    const fresh = items.filter((item) => !previousIds.has(item.id));
    const waiting = items.filter((item) => previousIds.has(item.id));
    const reminder = pr.pending.includes("remind_decision");
    const stillReady = pr.ready && items.length === 0 && !fixed(result);

    if (stillReady) {
      row(0, "✅ Pronto para merge", `${pr.title}; falta validar em stg, se ainda não validou`);
      changed ||= pr.pending.includes("notify_ready");
    }

    const ownerNotes: string[] = [];
    if (fresh.length > 0) {
      ownerNotes.push(`${fresh.length} decisão(ões) nova(s); ver thread`);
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
    if (waiting.length > 0) {
      const since = decisions?.since ? careShortDay(new Date(decisions.since)) : "?";
      row(2, "⏳ Esperando sua decisão", `desde ${since}${reminder ? "; ver thread" : ""} (responda no próprio PR)`);
      changed ||= reminder;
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

    for (const item of [...fresh, ...(reminder ? waiting : [])]) {
      thread.push(...decisionReply(pr, item, baseUrl));
      threadDecisions += 1;
    }
    for (const command of pr.commands.filter((item) => !item.known)) {
      thread.push({ text: `Comando ${command.id} não reconhecido em ${prLink(pr)} ([comentário](${command.commentUrl})).`, buttons: [] });
      changed = true;
    }
    if (items.length > 0) {
      buttons.push({
        text: `Decidir ${pr.repo}#${pr.number} (${items.length})`.slice(0, 75),
        url: decideUrl(baseUrl, pr, items.map((item) => item.id))
      });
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
    return { main: { text: `${title} · _sem mudança desde a última rodada_`, buttons }, thread: [], changed };
  }

  const blocks: string[] = [title];
  if (rows.length > 0) {
    blocks.push(
      ["| Situação | PR | Time | FT | Detalhe |", "|---|---|---|---|---|", ...rows.sort((a, b) => a.rank - b.rank).map((r) => r.line)].join("\n")
    );
  }
  if (threadDecisions > 0) {
    blocks.push(`🙋 **${threadDecisions} ${threadDecisions === 1 ? "decisão" : "decisões"} na thread** 👇`);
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
