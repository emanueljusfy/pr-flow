import { getGithubLogin } from "@/modules/app/lib/github-login-repository";
import { isJiraConfigured } from "@/modules/jira/lib/jira-config";
import { fetchJiraIssueDetail } from "@/modules/jira/lib/jira-issue-detail-service";
import { tryAcquireCareAgentLock } from "@/modules/pr-care/lib/agent-lock";
import { runCareAgent } from "@/modules/pr-care/lib/agent";
import {
  clearAllCareApplying,
  clearCareApplyingIds,
  clearStaleCareApplying,
  claimCareApplying,
  stripApplyingDecisionWork
} from "@/modules/pr-care/lib/applying";
import { careStamp } from "@/modules/pr-care/lib/care-time";
import { isCareChannelDue, runCareChannel } from "@/modules/pr-care/lib/channel";
import { applyCareHygiene, collectCarePrs, resolveCareOrphanFtEvidence } from "@/modules/pr-care/lib/collect";
import { defaultRunner } from "@/modules/prs/lib/gh-client";
import { buildCareDm } from "@/modules/pr-care/lib/dm";
import {
  CARE_AGENT_CONCURRENCY,
  CARE_AGENT_PENDING,
  CARE_GDC_REVIEWER,
  CARE_JUSTRACKER_REVIEWERS,
  careBaseUrl,
  type CareChannelOutcome,
  type CareLaneOrphanEvidence,
  type CareOpenedCard,
  type CareRelatedWork,
  type CareLanePlan,
  type CarePr,
  type CareResult,
  type CareRoundTrigger,
  type CareState
} from "@/modules/pr-care/lib/domain";
import {
  buildCareAgentGraph,
  careRecentlyMergedForDash,
  emptyCareLiveGraph,
  markCareConflictResolved,
  refreshCareAgentGraph,
  setCareAgentActivity,
  setCareAgentStatus,
  type CareLiveGraph,
  type CareOrchestratorPhase
} from "@/modules/pr-care/lib/live-graph";
import { ptBR } from "@/modules/messages/pt-BR";
import { advanceCarePhaseTiming, seedCareRoundPhaseTiming } from "@/modules/pr-care/lib/phase-duration";
import { getCareLiveMemory, publishCareLiveGraph } from "@/modules/pr-care/lib/live-hub";
import { classifyCareFts, moveCareJiraCard, readCareJiraCards } from "@/modules/pr-care/lib/jira";
import { careOrphanMineFts, planCareLanes } from "@/modules/pr-care/lib/lanes";
import { readLegacyCareState } from "@/modules/pr-care/lib/legacy-import";
import { buildCareCollection, needsReviewer, type CareCollection } from "@/modules/pr-care/lib/pending";
import { applyCareRound, markCareNotified, splitReopenedItems } from "@/modules/pr-care/lib/record";
import { listCareEnabledRepositorySlugs } from "@/modules/prs/lib/monitored-repositories-service";
import {
  failOrphanCareRounds,
  getCareConfig,
  hasRunningCareRound,
  insertCareRound,
  listCareCards,
  listUnreportedCareCards,
  loadCareState,
  markCareCardsReported,
  saveCareState,
  updateCareConfig,
  updateCareRound
} from "@/modules/pr-care/lib/repository";
import { isSlackConfigured } from "@/modules/slack/lib/slack-config";
import { sendPrivateSlackMessage } from "@/modules/slack/lib/slack-private-message-service";

export type CareRoundDeps = {
  now?: () => Date;
  getLogin?: () => Promise<string | null>;
  collect?: typeof collectCarePrs;
  /**
   * Care-enabled slugs for collect/closed detection.
   * Omit to load from Settings → Repositórios.
   * Return `undefined` in tests to keep legacy “any missing key may close” behavior.
   */
  careSlugs?: () => Promise<readonly string[] | undefined>;
  jiraConfigured?: () => boolean;
  classify?: typeof classifyCareFts;
  readCards?: typeof readCareJiraCards;
  moveCard?: typeof moveCareJiraCard;
  orphanEvidence?: typeof resolveCareOrphanFtEvidence;
  readCard?: (ft: string) => Promise<string | null>;
  runAgent?: typeof runCareAgent;
  hygiene?: typeof applyCareHygiene;
  slackConfigured?: () => boolean;
  channelDue?: typeof isCareChannelDue;
  runChannel?: typeof runCareChannel;
  sendDm?: typeof sendPrivateSlackMessage;
  readLegacy?: typeof readLegacyCareState;
  listCards?: typeof listUnreportedCareCards;
  listAllCards?: typeof listCareCards;
  markCards?: typeof markCareCardsReported;
  baseUrl?: string;
  /** When set, the round publishes coarse live-graph updates for the flowchart. */
  roundId?: string;
  publishLive?: typeof publishCareLiveGraph;
};

export type CareRoundOutcome = { summary: string; attention: number; agents: number; changed: boolean };

/** In-process lock; a `running` row covers a second process or a hot reload. */
let roundInProgress = false;

export function resetCareRoundLockForTests(): void {
  roundInProgress = false;
}

async function defaultReadCard(ft: string): Promise<string | null> {
  const detail = await fetchJiraIssueDetail(ft);
  return [detail.summary, detail.description].filter(Boolean).join("\n\n").slice(0, 8000) || null;
}

/** Copies the old skill's state once, the first time the routine runs here. */
export async function ensureCareLegacyImport(deps: Pick<CareRoundDeps, "readLegacy" | "now"> = {}): Promise<boolean> {
  if ((await getCareConfig()).legacyImported) {
    return false;
  }
  const current = await loadCareState();
  const legacy = Object.keys(current.prs).length === 0 ? await (deps.readLegacy ?? readLegacyCareState)() : null;
  if (legacy) {
    await saveCareState(legacy);
  }
  await updateCareConfig({ legacyImportedAt: (deps.now ?? (() => new Date()))() });
  return legacy !== null;
}

function needsAgent(pr: CarePr): boolean {
  const work = pr.pending.filter((item) => CARE_AGENT_PENDING.includes(item));
  if (pr.draft) {
    return work.includes("conflict") || work.includes("decision") || work.includes("recheck_wait");
  }
  return work.length > 0;
}

/** Stacked PRs go in one chain, base first; independent chains run side by side. */
export function careAgentChains(prs: readonly CarePr[]): CarePr[][] {
  const byBranch = new Map(prs.map((pr) => [`${pr.repo}:${pr.branch}`, pr]));
  const root = (pr: CarePr): CarePr => {
    let current = pr;
    for (let depth = 0; depth < prs.length; depth += 1) {
      const base = byBranch.get(`${current.repo}:${current.base}`);
      if (!base || base === current) {
        break;
      }
      current = base;
    }
    return current;
  };
  const depth = (pr: CarePr): number => {
    let current = pr;
    let count = 0;
    while (count < prs.length) {
      const base = byBranch.get(`${current.repo}:${current.base}`);
      if (!base || base === current) {
        break;
      }
      current = base;
      count += 1;
    }
    return count;
  };
  const chains = new Map<string, CarePr[]>();
  for (const pr of prs) {
    const key = root(pr).key;
    chains.set(key, [...(chains.get(key) ?? []), pr]);
  }
  return [...chains.values()].map((chain) => [...chain].sort((a, b) => depth(a) - depth(b)));
}

/** Cards opened by decisions of this PR (with the PRs that serve them) and PRs stacked on it. */
export function careRelatedWork(
  pr: CarePr,
  prs: readonly CarePr[],
  cards: readonly CareOpenedCard[]
): CareRelatedWork {
  return {
    cards: cards
      .filter((card) => card.prKey === pr.key)
      .map((card) => ({
        ft: card.jiraKey,
        decisionId: card.decisionId,
        summary: card.summary,
        prs: prs.filter((other) => other.key !== pr.key && other.ft === card.jiraKey).map((other) => other.url)
      })),
    stacked: prs
      .filter((other) => other.key !== pr.key && other.repo === pr.repo && other.base === pr.branch)
      .map((other) => ({ url: other.url, title: other.title, ft: other.ft }))
  };
}

async function runPool<T>(items: readonly T[], limit: number, work: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        await work(items[next++]);
      }
    })
  );
}

function emptyResult(pr: CarePr, state: CareState): CareResult {
  return { key: pr.key, threads: {}, commits: [], pushed: false, waiting: "", summary: state.prs[pr.key]?.last ?? "" };
}

/** One full round. Each external step fails on its own: the round goes on and says what it could not do. */
export async function executeCareRound(
  deps: CareRoundDeps,
  log: (line: string) => void
): Promise<CareRoundOutcome> {
  const now = (deps.now ?? (() => new Date()))();
  const login = (await (deps.getLogin ?? getGithubLogin)())?.trim();
  if (!login) {
    throw new Error("O PR Flow ainda não sabe seu login do GitHub; abra /prs para sincronizar antes.");
  }
  const config = await getCareConfig();
  const jira = (deps.jiraConfigured ?? isJiraConfigured)();
  const slack = (deps.slackConfigured ?? isSlackConfigured)();
  const notes: string[] = [];
  const publish = deps.publishLive ?? publishCareLiveGraph;
  // Keep the previous dash cards while collect/classify/lanes run — do not flash an empty graph.
  // Preserve prior phaseDurationsMs so idle/upcoming nodes still show last-round times.
  const previousGraph = getCareLiveMemory().graph;
  let graph: CareLiveGraph = previousGraph
    ? seedCareRoundPhaseTiming(structuredClone(previousGraph))
    : seedCareRoundPhaseTiming(emptyCareLiveGraph("collect"));
  const pushLive = async (phase: CareOrchestratorPhase, next?: CareLiveGraph) => {
    if (!deps.roundId) {
      return;
    }
    const base: CareLiveGraph = next
      ? {
          ...next,
          phaseDurationsMs: { ...(graph.phaseDurationsMs ?? {}) },
          phaseStartedAt: graph.phaseStartedAt,
          orchestrator: { ...next.orchestrator, phase: graph.orchestrator.phase }
        }
      : graph;
    graph = advanceCarePhaseTiming(base, phase);
    await publish({ roundId: deps.roundId, status: "running", graph }).catch(() => undefined);
  };
  await pushLive("collect");

  let state = await loadCareState();
  const careSlugs = deps.careSlugs
    ? await deps.careSlugs()
    : await listCareEnabledRepositorySlugs();
  if (careSlugs !== undefined && careSlugs.length === 0) {
    notes.push(
      "Nenhum repositório com Cuidar ligado em Configurações → Repositórios; a rodada não coleta PRs e não marca nada como mergeado."
    );
    log("nenhum repositório com Cuidar ligado — collect vazio de propósito");
  }
  const raws = deps.collect
    ? await deps.collect(login)
    : await collectCarePrs(login, defaultRunner, careSlugs ?? []);
  let collection: CareCollection = buildCareCollection(raws, state, login, now, careSlugs);
  for (const pr of collection.prs) {
    if (pr.prunedDecisionIds && pr.prunedDecisionIds.length > 0) {
      log(`${pr.key}: removida(s) decisão(ões) de comentário resolvido ou outdated: ${pr.prunedDecisionIds.join(", ")}`);
    }
  }
  log(`${raws.length} PR(s) aberto(s); com pendência: ${collection.attention.join(", ") || "nenhum"}`);

  const results = new Map<string, CareResult>();
  const classified = new Map<string, boolean>();
  const toClassify = [...new Set(collection.prs.filter((pr) => pr.pending.includes("classify") && pr.ft).map((pr) => pr.ft!))];
  if (toClassify.length > 0) {
    await pushLive("classify");
    if (!jira) {
      notes.push(`Jira não configurado no PR Flow: ${toClassify.join(", ")} sem contexto`);
    } else {
      try {
        const found = await (deps.classify ?? classifyCareFts)(toClassify);
        state = structuredClone(state);
        for (const [ft, inEpic] of found) {
          classified.set(ft, inEpic);
          (inEpic ? state.global.epicFts : state.global.outsideFts).push(ft);
        }
        const missing = toClassify.filter((ft) => !found.has(ft));
        if (missing.length > 0) {
          notes.push(`card não encontrado no Jira: ${missing.join(", ")}`);
        }
        collection = buildCareCollection(raws, state, login, now);
        log(`classificados: ${[...found].map(([ft, inEpic]) => `${ft}=${inEpic ? "gdc" : "outro"}`).join(", ") || "nenhum"}`);
      } catch (error) {
        notes.push(`não consegui classificar ${toClassify.join(", ")} no Jira (${message(error)})`);
      }
    }
  }
  const { prs } = collection;

  let lanes: CareLanePlan | null = null;
  let lanesChecked = false;
  let stampLaneDay = true;
  // Orphans (mine Executando/Revisar → Finalizado) on the daily check or when a PR just left the open set.
  const checkOrphans = collection.laneDaily || collection.closed.length > 0;
  if (checkOrphans || prs.some((pr) => pr.pending.includes("lane"))) {
    await pushLive("lanes");
    if (!jira) {
      notes.push("Jira não configurado no PR Flow: raias não conferidas");
    } else {
      try {
        const fts = [...new Set(prs.map((pr) => pr.ft).filter((ft): ft is string => Boolean(ft)))];
        const cards = await (deps.readCards ?? readCareJiraCards)(fts, checkOrphans);
        let orphanEvidence = new Map<string, CareLaneOrphanEvidence>();
        const orphanFts = careOrphanMineFts(prs, cards);
        if (orphanFts.length > 0) {
          try {
            orphanEvidence = await (deps.orphanEvidence ?? resolveCareOrphanFtEvidence)(orphanFts, state, login);
          } catch (error) {
            notes.push(`não consegui procurar PRs mergeados dos cards sem PR aberto (${message(error)})`);
          }
        }
        lanes = planCareLanes(prs, cards, orphanEvidence);
        for (const move of lanes.moves) {
          try {
            await (deps.moveCard ?? moveCareJiraCard)(move, now);
            move.ok = true;
            log(`Jira: ${move.ft} ${move.from} → ${move.to}`);
          } catch (error) {
            move.ok = false;
            log(`Jira: falhou mover ${move.ft} (${message(error)})`);
          }
        }
        // Failed Finalizado must not burn the daily stamp — retry next round the same day.
        if (lanes.moves.some((move) => move.to === "Finalizado" && move.ok === false)) {
          stampLaneDay = false;
        }
        lanesChecked = true;
      } catch (error) {
        notes.push(`não consegui conferir as raias no Jira (${message(error)})`);
      }
    }
  }

  // Drop decision commands already claimed by decision-apply (or settled); clear stale claims first.
  state = structuredClone(state);
  for (const pr of prs) {
    const seen = state.prs[pr.key];
    if (seen) {
      clearStaleCareApplying(seen, now);
    }
  }
  const stripped = prs.map((pr) => stripApplyingDecisionWork(pr, state.prs[pr.key], now));
  collection = { ...collection, prs: stripped };
  const targets = stripped.filter(needsAgent);
  const claimedIds = new Map<string, string[]>();
  const agentRan = new Set<string>();
  const chains = careAgentChains(targets);
  const recentlyMerged = careRecentlyMergedForDash(state, now, collection.closed);
  await pushLive("agents", buildCareAgentGraph(graph, chains, stripped, recentlyMerged));
  const runAgent = deps.runAgent ?? runCareAgent;
  const readCard = deps.readCard ?? defaultReadCard;
  const openedCards = targets.length > 0 ? await (deps.listAllCards ?? listCareCards)().catch(() => []) : [];
  const concurrency = Math.max(1, config.agentConcurrency || CARE_AGENT_CONCURRENCY);
  await runPool(chains, concurrency, async (chain) => {
    for (const pr of chain) {
      const release = tryAcquireCareAgentLock(pr.key);
      if (!release) {
        log(`${pr.key}: agente já em andamento (mutex); pulo nesta rodada`);
        notes.push(`agente já rodando em [${pr.key}](${pr.url}); pulo nesta rodada`);
        continue;
      }
      try {
        const fresh = await loadCareState();
        const agentPr = stripApplyingDecisionWork(pr, fresh.prs[pr.key], now);
        if (!needsAgent(agentPr)) {
          log(`${pr.key}: decisão já resolvida; pulo o agente nesta rodada`);
          continue;
        }
        const decisionIds = agentPr.commands.map((command) => command.id);
        if (decisionIds.length > 0) {
          const row = (fresh.prs[pr.key] ??= { threads: {}, conversation: {} });
          claimCareApplying(row, decisionIds, "round", now);
          await saveCareState(fresh, { keys: [pr.key], global: false }).catch(() => undefined);
          claimedIds.set(
            pr.key,
            decisionIds.map((id) => id.toUpperCase())
          );
        }
        agentRan.add(pr.key);
        log(`agente em ${pr.key} (${agentPr.pending.join(", ")})`);
        graph = setCareAgentStatus(graph, pr.key, "running", {
          activity: ptBR.prCare.flow.activityStarting
        });
        await pushLive("agents");
        let card: string | null = null;
        if (jira && pr.ft) {
          card = await readCard(pr.ft).catch(() => null);
        }
        const outcome = await runAgent({
          pr: agentPr,
          agentId: config.agentId,
          model: config.model,
          card,
          related: careRelatedWork(pr, stripped, openedCards),
          onActivity: (phrase) => {
            graph = setCareAgentActivity(graph, pr.key, phrase);
            if (deps.roundId) {
              void publish({ roundId: deps.roundId, status: "running", graph, persist: false }).catch(() => undefined);
            }
          }
        });
        if (outcome.ok) {
          const { result, reopened } = splitReopenedItems(pr, outcome.result);
          results.set(pr.key, result);
          for (const item of reopened) {
            notes.push(
              `não reabri em [${pr.key}](${pr.url}) um assunto que você já decidiu: ${(item.task ?? item.what).slice(0, 200)}`
            );
          }
          let pending: CarePr["pending"] | undefined;
          if (result.conflict === "resolved") {
            markCareConflictResolved(pr);
            const current = graph.agents.find((agent) => agent.prKey === pr.key)?.pending ?? pr.pending;
            pending = current.filter((item) => item !== "conflict");
          }
          graph = setCareAgentStatus(graph, pr.key, "succeeded", {
            summary: result.summary || undefined,
            pending
          });
          log(`${pr.key}: ${result.summary || "sem resumo"}`);
        } else {
          notes.push(`agente falhou em [${pr.key}](${pr.url}): ${outcome.error}; tento de novo na próxima rodada`);
          const claimed = claimedIds.get(pr.key) ?? [];
          if (claimed.length > 0) {
            const failed = await loadCareState();
            const row = failed.prs[pr.key];
            if (row) {
              clearCareApplyingIds(row, claimed);
              await saveCareState(failed, { keys: [pr.key], global: false }).catch(() => undefined);
            }
          }
          graph = setCareAgentStatus(graph, pr.key, "failed", { error: outcome.error });
          log(`${pr.key}: agente falhou (${outcome.error})`);
        }
        await pushLive("agents");
      } finally {
        release();
      }
    }
  });

  const targetKeys = new Set(targets.map((pr) => pr.key));
  for (const pr of stripped) {
    if (pr.pending.length === 0 || targetKeys.has(pr.key)) {
      continue;
    }
    const result = emptyResult(pr, state);
    if (pr.draft && pr.pending.includes("comments")) {
      for (const thread of pr.threads) {
        result.threads[thread.id] = "precisa_de_voce";
      }
      for (const id of pr.newConversation) {
        result.threads[id] = "precisa_de_voce";
      }
      notes.push(`[${pr.key}](${pr.url}) está em draft e tem comentário novo; não tratei`);
    }
    results.set(pr.key, result);
  }
  for (const pr of stripped) {
    const result = results.get(pr.key);
    if (result && pr.ft && classified.has(pr.ft)) {
      result.inEpic = classified.get(pr.ft);
    }
  }

  await pushLive("hygiene");
  for (const pr of stripped.filter((item) => !item.draft && item.pending.includes("hygiene"))) {
    const reviewers = !needsReviewer(pr, login) ? [] : pr.context === "gdc" ? [CARE_GDC_REVIEWER] : [...CARE_JUSTRACKER_REVIEWERS];
    const assignee = pr.assignees.includes(login) ? null : login;
    if (!assignee && reviewers.length === 0) {
      continue;
    }
    const errors = await (deps.hygiene ?? applyCareHygiene)({ repo: pr.repo, number: pr.number, assignee, reviewers });
    log(`higiene em ${pr.key}: ${errors.length === 0 ? "ok" : errors.join("; ")}`);
    if (errors.length > 0) {
      notes.push(`higiene falhou em [${pr.key}](${pr.url}): ${errors.join("; ")}`);
    }
  }

  let channel: CareChannelOutcome | null = null;
  let channelState = state.global.channel;
  if (slack) {
    await pushLive("channel");
    try {
      const due = collection.attention.length > 0 || (await (deps.channelDue ?? isCareChannelDue)(channelState, now));
      if (due) {
        const ran = await (deps.runChannel ?? runCareChannel)(channelState, now);
        channel = ran.outcome;
        channelState = ran.state;
        // Persist marked threads before the DM so an overlapping round does not re-post "Mergeada".
        const channelSnap = await loadCareState();
        channelSnap.global.channel = channelState;
        await saveCareState(channelSnap, { keys: [], global: true }).catch(() => undefined);
        log(`canal: ${channel.marked.length} thread(s) marcada(s), ${channel.partial.length} parcial(is)`);
      }
    } catch (error) {
      notes.push(`não consegui ler o canal de merges (${message(error)})`);
    }
  }

  const cards: CareOpenedCard[] = await (deps.listCards ?? listUnreportedCareCards)().catch(() => []);
  for (const card of cards) {
    log(`Jira: card ${card.jiraKey} aberto por ${card.decisionId} de ${card.prKey}`);
  }

  let after = applyCareRound({ state, collection, results, lanesChecked, stampLaneDay, now });
  after.global.channel = channelState;
  // Agent finished: drop leftover applying claims so unsettled ids can retry next round.
  for (const key of targetKeys) {
    if (after.prs[key]?.applying) {
      clearAllCareApplying(after.prs[key]);
    }
  }

  let notified = false;
  const dm = buildCareDm({
    prs: stripped,
    before: state,
    after,
    results,
    lanes,
    laneDaily: collection.laneDaily,
    channel,
    cards,
    notes,
    baseUrl: deps.baseUrl ?? careBaseUrl(),
    now
  });
  await pushLive("dm");
  if (slack) {
    try {
      if (dm.changed) {
        const send = deps.sendDm ?? sendPrivateSlackMessage;
        const main = await send({ text: dm.main.text, markdown: true, buttons: dm.main.buttons.slice(0, 25) });
        for (const reply of dm.thread) {
          await send({ text: reply.text, markdown: true, buttons: reply.buttons, threadTs: main.ts });
        }
        after = markCareNotified(after, collection, now);
        notified = true;
        await (deps.markCards ?? markCareCardsReported)(cards.map((card) => card.jiraKey), now).catch(() => undefined);
        log(`DM enviada (${dm.thread.length} resposta(s) na thread)`);
      } else {
        log("DM omitida (sem mudança desde a última rodada)");
      }
    } catch (error) {
      log(`DM falhou (${message(error)})`);
    }
  } else {
    log("Slack não configurado: sem DM nem canal");
  }

  await persistCareRoundSave({
    collection,
    results,
    lanesChecked,
    stampLaneDay,
    now,
    channelState: channel ? channelState : null,
    claimedIds,
    agentRan,
    notified
  });
  if (deps.roundId) {
    const mergedForDash = careRecentlyMergedForDash(after, now, collection.closed);
    const refreshed = refreshCareAgentGraph(graph, chains, stripped, mergedForDash);
    graph = advanceCarePhaseTiming(
      {
        ...refreshed,
        phaseDurationsMs: { ...(graph.phaseDurationsMs ?? {}) },
        phaseStartedAt: graph.phaseStartedAt,
        orchestrator: { ...refreshed.orchestrator, phase: graph.orchestrator.phase }
      },
      "done"
    );
    await publish({ roundId: deps.roundId, status: "succeeded", graph }).catch(() => undefined);
  }
  const fixed = [...results.values()].filter((result) => result.commits.length > 0 || result.pushed).length;
  return {
    summary: `${raws.length} PR(s), ${collection.attention.length} com pendência, ${targets.length} agente(s), ${fixed} com commit${notes.length > 0 ? `, ${notes.length} aviso(s)` : ""}`,
    attention: collection.attention.length,
    agents: targets.length,
    changed: dm.changed
  };
}

function message(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).slice(0, 200);
}

/** Same cap as `record.ts`, so a settle that landed during the round is not sliced off. */
const CARE_SETTLED_KEEP = 20;

/** `settled.at` is UTC seconds. A settle in the round's start second counts as during the round. */
function careRoundStartSecondMs(roundStartedAtMs: number): number {
  return Math.floor(roundStartedAtMs / 1000) * 1000;
}

function careRoundWriteKeys(
  collection: CareCollection,
  results: ReadonlyMap<string, CareResult>,
  lanesChecked: boolean
): string[] {
  const keys = new Set<string>(results.keys());
  for (const key of collection.closed) {
    keys.add(key);
  }
  if (lanesChecked) {
    for (const pr of collection.prs) {
      if (pr.pending.includes("lane")) {
        keys.add(pr.key);
      }
    }
  }
  return [...keys];
}

/** A decision settled after the round started must stay settled, even if this round's needsYou still lists it. */
function retainSettledAfterRoundStart(fresh: CareState, persisted: CareState, roundStartedAtMs: number): void {
  for (const [key, freshPr] of Object.entries(fresh.prs)) {
    const late = (freshPr.settled ?? []).filter(
      (item) => Date.parse(item.at) >= careRoundStartSecondMs(roundStartedAtMs)
    );
    if (late.length === 0) {
      continue;
    }
    const row = persisted.prs[key];
    if (!row) {
      continue;
    }
    const lateIds = new Set(late.map((item) => item.id));
    if (row.decisions) {
      const items = row.decisions.items.filter((item) => !lateIds.has(item.id));
      if (items.length === 0) {
        delete row.decisions;
      } else {
        row.decisions = { ...row.decisions, items };
      }
    }
    clearCareApplyingIds(row, [...lateIds]);
    const rest = (row.settled ?? []).filter((item) => !lateIds.has(item.id));
    row.settled = [...rest, ...late].slice(-CARE_SETTLED_KEEP);
  }
}

async function persistCareRoundSave(input: {
  collection: CareCollection;
  results: ReadonlyMap<string, CareResult>;
  lanesChecked: boolean;
  stampLaneDay: boolean;
  now: Date;
  channelState: CareState["global"]["channel"] | null;
  claimedIds: ReadonlyMap<string, readonly string[]>;
  agentRan: ReadonlySet<string>;
  notified: boolean;
}): Promise<void> {
  const fresh = await loadCareState();
  let persisted = applyCareRound({
    state: fresh,
    collection: input.collection,
    results: input.results,
    lanesChecked: input.lanesChecked,
    stampLaneDay: input.stampLaneDay,
    now: input.now
  });
  if (input.channelState) {
    persisted.global.channel = input.channelState;
  }
  for (const key of input.agentRan) {
    const ids = input.claimedIds.get(key);
    const row = persisted.prs[key];
    if (!ids || ids.length === 0 || !row?.applying || row.applying.source !== "round") {
      continue;
    }
    clearCareApplyingIds(row, ids);
  }
  if (input.notified) {
    persisted = markCareNotified(persisted, input.collection, input.now);
  }
  retainSettledAfterRoundStart(fresh, persisted, input.now.getTime());
  await saveCareState(persisted, {
    keys: careRoundWriteKeys(input.collection, input.results, input.lanesChecked),
    global: true
  });
}

export type StartCareRoundResult =
  | { status: "busy" }
  | { status: "started"; roundId: string; done: Promise<CareRoundOutcome | null> };

/** Starts a round unless one is running. `done` resolves when it ends (null when it failed). */
export async function startCareRound(trigger: CareRoundTrigger, deps: CareRoundDeps = {}): Promise<StartCareRoundResult> {
  if (roundInProgress) {
    return { status: "busy" };
  }
  roundInProgress = true;
  const clock = deps.now ?? (() => new Date());
  let roundId: string;
  try {
    // DB `running` without this process's lock = dead after restart/hot reload.
    await failOrphanCareRounds(clock());
    if (await hasRunningCareRound()) {
      roundInProgress = false;
      return { status: "busy" };
    }
    await ensureCareLegacyImport(deps);
    roundId = await insertCareRound(trigger, clock());
  } catch (error) {
    roundInProgress = false;
    throw error;
  }

  const lines: string[] = [];
  const log = (line: string) => {
    lines.push(`${careStamp(new Date()).slice(6)} ${line}`);
    void updateCareRound(roundId, { log: lines.join("\n") }).catch(() => undefined);
  };

  const done = (async () => {
    try {
      const outcome = await executeCareRound({ ...deps, roundId }, log);
      await updateCareRound(roundId, { status: "succeeded", summary: outcome.summary, log: lines.join("\n"), finishedAt: new Date() });
      return outcome;
    } catch (error) {
      lines.push(`erro: ${message(error)}`);
      const memoryGraph = getCareLiveMemory().graph ?? emptyCareLiveGraph("failed");
      const failedGraph = advanceCarePhaseTiming(memoryGraph, "failed");
      await publishCareLiveGraph({ roundId, status: "failed", graph: failedGraph }).catch(() => undefined);
      await updateCareRound(roundId, {
        status: "failed",
        summary: message(error),
        log: lines.join("\n"),
        finishedAt: new Date()
      }).catch(() => undefined);
      return null;
    } finally {
      const config = await getCareConfig().catch(() => null);
      if (config) {
        await updateCareConfig({ nextRunAt: new Date(Date.now() + config.intervalMinutes * 60_000) }).catch(() => undefined);
      }
      roundInProgress = false;
    }
  })();

  return { status: "started", roundId, done };
}

export type CareCronTickResult =
  | { status: "disabled" | "not_due" | "busy" }
  | { status: "ran"; outcome: CareRoundOutcome | null };

/** Called every minute: reclaims orphan `running` rows, then runs when the routine is on and due. */
export async function runCareCronTick(deps: CareRoundDeps = {}): Promise<CareCronTickResult> {
  const clock = deps.now ?? (() => new Date());
  if (!roundInProgress) {
    await failOrphanCareRounds(clock());
  }
  const config = await getCareConfig();
  if (!config.enabled) {
    return { status: "disabled" };
  }
  if (clock().getTime() < new Date(config.nextRunAt).getTime()) {
    return { status: "not_due" };
  }
  const started = await startCareRound("cron", deps);
  if (started.status === "busy") {
    return { status: "busy" };
  }
  return { status: "ran", outcome: await started.done };
}
