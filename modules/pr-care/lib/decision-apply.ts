import { getGithubLogin } from "@/modules/app/lib/github-login-repository";
import { tryAcquireCareAgentLock } from "@/modules/pr-care/lib/agent-lock";
import { runCareAgent, type CareAgentOutcome } from "@/modules/pr-care/lib/agent";
import {
  claimableDecisionIds,
  clearAllCareApplying,
  clearCareApplyingIds,
  clearStaleCareApplying,
  keepDecisionCommands,
  writeCareApplyingClaim
} from "@/modules/pr-care/lib/applying";
import { careStamp } from "@/modules/pr-care/lib/care-time";
import { collectCarePr } from "@/modules/pr-care/lib/collect";
import { careFeedbackPending, type CareResult, type CareRoundTrigger } from "@/modules/pr-care/lib/domain";
import {
  emptyCareLiveGraph,
  setCareAgentActivity,
  setCareAgentStatus,
  type CareLiveGraph
} from "@/modules/pr-care/lib/live-graph";
import { ptBR } from "@/modules/messages/pt-BR";
import { getCareLiveMemory, publishCareLiveGraph } from "@/modules/pr-care/lib/live-hub";
import { computeCarePr } from "@/modules/pr-care/lib/pending";
import { applyCareRound, splitReopenedItems } from "@/modules/pr-care/lib/record";
import {
  getCareConfig,
  insertCareRound,
  listCareCards,
  loadCareState,
  saveCareState,
  updateCareRound
} from "@/modules/pr-care/lib/repository";
import { defaultRunner, type CommandRunner } from "@/modules/prs/lib/gh-client";
import { writeSystemLogFireAndForget } from "@/modules/observability/lib/system-logger";
import { sanitizeErrorForLog } from "@/modules/observability/lib/log-sanitize";

const LOG_SOURCE = "pr-care:decision-apply";

export type CareDecisionApplyInput = {
  repo: string;
  pr: number;
  ids: string[];
  /** `feedback`: the ids are manual items with an owner or agent feedback to analyse, not PR commands. */
  trigger?: Extract<CareRoundTrigger, "decision" | "feedback">;
};

export type CareDecisionApplyResult =
  | { status: "started"; roundId: string; done: Promise<void> }
  | { status: "skipped"; reason: "nothing_to_claim" | "mutex_held" | "no_commands" | "no_login" };

export type CareDecisionApplyDeps = {
  now?: () => Date;
  getLogin?: () => Promise<string | null>;
  collectOne?: typeof collectCarePr;
  runAgent?: typeof runCareAgent;
  loadState?: typeof loadCareState;
  saveState?: typeof saveCareState;
  getConfig?: typeof getCareConfig;
  insertRound?: typeof insertCareRound;
  updateRound?: typeof updateCareRound;
  listCards?: typeof listCareCards;
  publishLive?: typeof publishCareLiveGraph;
  run?: CommandRunner;
};

function prKey(repo: string, pr: number): string {
  return `${repo}#${pr}`;
}

function message(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).slice(0, 200);
}

async function patchAgentCard(
  publish: typeof publishCareLiveGraph,
  roundId: string,
  key: string,
  status: "running" | "succeeded" | "failed",
  detail?: { summary?: string; error?: string; activity?: string }
): Promise<void> {
  const memory = getCareLiveMemory();
  const base: CareLiveGraph = memory.graph ? structuredClone(memory.graph) : emptyCareLiveGraph("agents");
  // Ensure the PR card exists so a patch is visible even before a full round published it.
  if (!base.agents.some((agent) => agent.prKey === key)) {
    const [repo, number] = key.split("#");
    base.agents.push({
      id: `agent:${key}`,
      prKey: key,
      repo: repo ?? key,
      number: Number(number) || 0,
      ft: null,
      pending: ["decision"],
      status: "watching"
    });
  }
  const graph = setCareAgentStatus(base, key, status, detail);
  const liveStatus =
    memory.status === "running" || status === "running" ? "running" : memory.status || "succeeded";
  await publish({
    roundId: memory.roundId || roundId,
    status: liveStatus,
    graph
  });
}

/**
 * After a successful decisions comment: claim ids, run the care agent for that PR only,
 * settle via applyCareRound, and patch the live card. Fire-and-forget from the route.
 */
export async function startCareDecisionApply(
  input: CareDecisionApplyInput,
  deps: CareDecisionApplyDeps = {}
): Promise<CareDecisionApplyResult> {
  const now = (deps.now ?? (() => new Date()))();
  const key = prKey(input.repo, input.pr);
  const posted = input.ids.map((id) => id.toUpperCase());

  const loadState = deps.loadState ?? loadCareState;
  const saveState = deps.saveState ?? saveCareState;
  const saveKey: typeof saveState = (next) => saveState(next, { keys: [key], global: false });
  let state = await loadState();
  const seen = state.prs[key];
  if (seen) {
    clearStaleCareApplying(seen, now);
  }

  const trigger = input.trigger ?? "decision";
  const claimable =
    trigger === "feedback"
      ? claimableDecisionIds(posted, state.prs[key], now).filter((id) =>
          (state.prs[key]?.decisions?.items ?? []).some((item) => item.id === id && careFeedbackPending(item))
        )
      : claimableDecisionIds(posted, state.prs[key], now);
  if (claimable.length === 0) {
    return { status: "skipped", reason: "nothing_to_claim" };
  }

  const release = tryAcquireCareAgentLock(key);
  if (!release) {
    return { status: "skipped", reason: "mutex_held" };
  }

  const insertRound = deps.insertRound ?? insertCareRound;
  const updateRound = deps.updateRound ?? updateCareRound;
  const publish = deps.publishLive ?? publishCareLiveGraph;
  let roundId: string;
  try {
    state = writeCareApplyingClaim(state, key, claimable, trigger === "feedback" ? "feedback" : "decision", now);
    await saveKey(state);
    roundId = await insertRound(trigger, now);
  } catch (error) {
    release();
    throw error;
  }

  const done = (async () => {
    const lines: string[] = [];
    const log = (line: string) => {
      lines.push(`${careStamp(new Date()).slice(6)} ${line}`);
      void updateRound(roundId, { log: lines.join("\n") }).catch(() => undefined);
    };
    try {
      await patchAgentCard(publish, roundId, key, "running", {
        activity: ptBR.prCare.flow.activityStarting
      });
      const login = await (deps.getLogin ?? getGithubLogin)();
      if (!login) {
        log("sem login GitHub; desisto do apply");
        const cleared = structuredClone(await loadState());
        if (cleared.prs[key]) {
          clearCareApplyingIds(cleared.prs[key], claimable);
          await saveKey(cleared);
        }
        await updateRound(roundId, {
          status: "failed",
          summary: "sem login GitHub",
          log: lines.join("\n"),
          finishedAt: new Date()
        });
        await patchAgentCard(publish, roundId, key, "failed", { error: "sem login GitHub" });
        return;
      }

      const collectOne = deps.collectOne ?? collectCarePr;
      const raw = await collectOne(input.repo, input.pr, login, deps.run ?? defaultRunner);
      const fresh = await loadState();
      if (fresh.prs[key]) {
        clearStaleCareApplying(fresh.prs[key], now);
      }
      const computed = computeCarePr(raw, fresh, login, now);
      const scoped =
        trigger === "feedback"
          ? { ...computed, commands: [], pending: ["manual_feedback" as const] }
          : keepDecisionCommands(computed, claimable);
      const hasWork =
        trigger === "feedback"
          ? computed.decisions.some((item) => claimable.includes(item.id) && careFeedbackPending(item))
          : scoped.commands.length > 0;
      if (!hasWork) {
        log(
          trigger === "feedback"
            ? `${key}: nenhum retorno de ${claimable.join(",")} ainda visível; pulo`
            : `${key}: nenhum comando das decisões ${claimable.join(",")} ainda visível; pulo`
        );
        if (fresh.prs[key]) {
          clearCareApplyingIds(fresh.prs[key], claimable);
          await saveKey(fresh);
        }
        await updateRound(roundId, {
          status: "succeeded",
          summary: `${key}: sem comandos visíveis ainda`,
          log: lines.join("\n"),
          finishedAt: new Date()
        });
        await patchAgentCard(publish, roundId, key, "succeeded", { summary: "sem comandos visíveis ainda" });
        return;
      }

      log(
        trigger === "feedback"
          ? `agente em ${key} (retorno: ${claimable.join(",")})`
          : `agente em ${key} (decision: ${scoped.commands.map((c) => c.id).join(",")})`
      );
      const config = await (deps.getConfig ?? getCareConfig)();
      const openedCards = await (deps.listCards ?? listCareCards)().catch(() => []);
      const related = {
        cards: openedCards
          .filter((card) => card.prKey === key)
          .map((card) => ({
            ft: card.jiraKey,
            decisionId: card.decisionId,
            summary: card.summary,
            prs: [] as string[]
          })),
        stacked: [] as Array<{ url: string; title: string; ft: string | null }>
      };
      const outcome: CareAgentOutcome = await (deps.runAgent ?? runCareAgent)({
        pr: scoped,
        agentId: config.agentId,
        model: config.model,
        card: null,
        related,
        onActivity: (phrase) => {
          const memory = getCareLiveMemory();
          if (!memory.graph) {
            return;
          }
          const updated = setCareAgentActivity(structuredClone(memory.graph), key, phrase);
          void publish({ roundId, status: "running", graph: updated, persist: false });
        }
      });

      const after = await loadState();
      if (outcome.ok) {
        const { result, reopened } = splitReopenedItems(scoped, outcome.result);
        for (const item of reopened) {
          log(`não reabri em ${key}: ${(item.task ?? item.what).slice(0, 120)}`);
        }
        const results = new Map<string, CareResult>([[key, result]]);
        const collection = {
          prs: [scoped],
          attention: [key],
          closed: [] as string[],
          laneDaily: false
        };
        const next = applyCareRound({
          state: after,
          collection,
          results,
          lanesChecked: false,
          now: (deps.now ?? (() => new Date()))()
        });
        const settledSeen = next.prs[key];
        if (settledSeen) {
          clearCareApplyingIds(settledSeen, claimable);
        }
        await saveKey(next);
        log(`${key}: ${result.summary || "sem resumo"}`);
        await patchAgentCard(publish, roundId, key, "succeeded", { summary: result.summary || undefined });
        await updateRound(roundId, {
          status: "succeeded",
          summary: `${key}: ${result.summary || "ok"}`,
          log: lines.join("\n"),
          finishedAt: new Date()
        });
      } else {
        const failed = structuredClone(after);
        if (failed.prs[key]) {
          clearAllCareApplying(failed.prs[key]);
        }
        await saveKey(failed);
        log(`${key}: agente falhou (${outcome.error})`);
        await patchAgentCard(publish, roundId, key, "failed", { error: outcome.error });
        await updateRound(roundId, {
          status: "failed",
          summary: `${key}: ${outcome.error}`,
          log: lines.join("\n"),
          finishedAt: new Date()
        });
      }
    } catch (error) {
      lines.push(`erro: ${message(error)}`);
      try {
        const failed = structuredClone(await loadState());
        if (failed.prs[key]) {
          clearAllCareApplying(failed.prs[key]);
        }
        await saveKey(failed);
      } catch {
        // best-effort clear
      }
      await updateRound(roundId, {
        status: "failed",
        summary: message(error),
        log: lines.join("\n"),
        finishedAt: new Date()
      }).catch(() => undefined);
      await patchAgentCard(publish, roundId, key, "failed", { error: message(error) }).catch(() => undefined);
      writeSystemLogFireAndForget({
        level: "error",
        source: LOG_SOURCE,
        message: "decision apply failed",
        details: { key, error: sanitizeErrorForLog(error) }
      });
    } finally {
      release();
    }
  })();

  return { status: "started", roundId, done };
}

/** Fire-and-forget wrapper for the decisions route: never throws into the HTTP response. */
export function kickCareDecisionApply(input: CareDecisionApplyInput, deps?: CareDecisionApplyDeps): void {
  void startCareDecisionApply(input, deps).catch((error) => {
    writeSystemLogFireAndForget({
      level: "error",
      source: LOG_SOURCE,
      message: "decision apply kick failed",
      details: { repo: input.repo, pr: input.pr, error: sanitizeErrorForLog(error) }
    });
  });
}
