import { clearCareApplyingIds } from "@/modules/pr-care/lib/applying";
import { careIsoSeconds, careLocalDay } from "@/modules/pr-care/lib/care-time";
import type {
  CareDecisionItem,
  CarePr,
  CarePrState,
  CareResult,
  CareSettledDecision,
  CareState
} from "@/modules/pr-care/lib/domain";
import {
  collectStaleThreadTokens,
  isDecisionThreadStale,
  type CareCollection
} from "@/modules/pr-care/lib/pending";

function idNumber(id: string | undefined): number {
  return id && /^D\d+$/i.test(id) ? Number(id.slice(1)) : 0;
}

/**
 * IDs for the list an agent returned: an item keeps its ID, an unnumbered one that repeats
 * a stored item (same link and text) gets that ID back, a new one gets the next never-used number.
 */
export function assignDecisionIds(
  items: ReadonlyArray<Omit<CareDecisionItem, "id"> & { id?: string }>,
  previous: readonly CareDecisionItem[],
  lastId: number
): CareDecisionItem[] {
  const known = new Map(previous.map((item) => [`${item.link ?? ""}\u0000${item.what}`, item.id]));
  let next = Math.max(lastId, ...previous.map((item) => idNumber(item.id)), ...items.map((item) => idNumber(item.id))) + 1;
  return items.map((item) => {
    if (item.id) {
      return { ...item, id: item.id.toUpperCase() };
    }
    const reused = known.get(`${item.link ?? ""}\u0000${item.what}`);
    return { ...item, id: reused ?? `D${next++}` };
  });
}

const SETTLED_MAX = 20;

/**
 * Keeps what PR Flow owns on an item when the agent rewrites the list: the feedback the owner or
 * another agent sent, and the runbook. The draft comes from the agent, tied to the feedback it saw
 * when the run started (`snapshot`), so a feedback sent mid-run stays pending for the next run.
 */
function mergeOwnerFields(
  item: CareDecisionItem,
  agentDraft: Pick<NonNullable<CareDecisionItem["draft"]>, "text" | "status"> | undefined,
  previous: readonly CareDecisionItem[],
  snapshot: readonly CareDecisionItem[],
  now: Date
): CareDecisionItem {
  const before = previous.find((entry) => entry.id === item.id);
  const answered = snapshot.find((entry) => entry.id === item.id)?.feedback?.at;
  const runbook = item.runbook ?? before?.runbook;
  const feedback = before?.feedback;
  let draft = before?.draft;
  if (answered) {
    if (agentDraft) {
      draft = { ...agentDraft, at: now.toISOString(), feedbackAt: answered };
    } else if (draft?.feedbackAt !== answered) {
      draft = {
        text: "O retorno chegou, mas a rotina não fechou a resposta. Conferir o retorno e o que falta em o que.",
        status: "missing",
        at: now.toISOString(),
        feedbackAt: answered
      };
    }
  }
  return {
    ...item,
    ...(runbook ? { runbook } : {}),
    ...(feedback ? { feedback } : {}),
    ...(draft ? { draft } : {})
  };
}

/** Takes an item off the owner's list after it was answered from PR Flow, and records it as settled. */
export function settleCareManualItem(state: CareState, key: string, settled: CareSettledDecision): CareState {
  const next: CareState = structuredClone(state);
  const seen = next.prs[key];
  if (!seen) {
    return next;
  }
  const remaining = (seen.decisions?.items ?? []).filter((item) => item.id !== settled.id);
  if (seen.decisions) {
    if (remaining.length > 0) {
      seen.decisions = { ...seen.decisions, items: remaining };
    } else {
      delete seen.decisions;
    }
  }
  seen.settled = [...(seen.settled ?? []).filter((item) => item.id !== settled.id), settled].slice(-SETTLED_MAX);
  clearCareApplyingIds(seen, [settled.id]);
  return next;
}

/**
 * Takes out of a result the items that reopen a settled subject: new ones that point at a comment or
 * review older than the last decision, in a round where nobody said anything new.
 */
export function splitReopenedItems(
  pr: CarePr,
  result: CareResult
): { result: CareResult; reopened: NonNullable<CareResult["needsYou"]> } {
  const settledAt = pr.settled.map((item) => item.at).sort().at(-1);
  if (!result.needsYou || !settledAt || pr.commands.length > 0 || pr.newConversation.length > 0) {
    return { result, reopened: [] };
  }
  const openIds = new Set(pr.decisions.map((item) => item.id));
  const openLinks = new Set(pr.decisions.map((item) => item.link));
  const saidAt = new Map([
    ...pr.conversation.map((comment) => [comment.url, comment.version] as const),
    ...pr.history.map((entry) => [entry.url, entry.at] as const)
  ]);
  const isReopened = (item: { id?: string; link?: string }) => {
    const at = item.link ? saidAt.get(item.link) : undefined;
    return !(item.id && openIds.has(item.id)) && !openLinks.has(item.link) && at !== undefined && at <= settledAt;
  };
  return {
    result: { ...result, needsYou: result.needsYou.filter((item) => !isReopened(item)) },
    reopened: result.needsYou.filter(isReopened)
  };
}

function prState(state: CareState, key: string): CarePrState {
  state.prs[key] ??= { threads: {}, conversation: {} };
  state.prs[key].threads ??= {};
  state.prs[key].conversation ??= {};
  return state.prs[key];
}

/**
 * State after a round. A PR without a result keeps what it had, so its pending work comes back.
 * `lanesChecked` is false when Jira could not be read: the lane check then repeats next round.
 * `stampLaneDay` false keeps the daily orphan check open (e.g. Finalizado move failed).
 */
export function applyCareRound(input: {
  state: CareState;
  collection: CareCollection;
  results: ReadonlyMap<string, CareResult>;
  lanesChecked: boolean;
  stampLaneDay?: boolean;
  now: Date;
}): CareState {
  const state: CareState = structuredClone(input.state);
  const { collection, results, now } = input;
  const today = careLocalDay(now);

  if (input.lanesChecked) {
    for (const pr of collection.prs) {
      if (pr.pending.includes("lane")) {
        prState(state, pr.key).laneSeen = `${pr.ft}|${pr.draft}`;
      }
    }
    if (collection.laneDaily && input.stampLaneDay !== false) {
      state.global.laneDay = today;
    }
  }

  for (const pr of collection.prs) {
    const seen = prState(state, pr.key);
    seen.url = pr.url;
    seen.ft = pr.ft;
    if (pr.prunedDecisionIds && pr.prunedDecisionIds.length > 0) {
      if (seen.decisions) {
        const pruned = new Set(pr.prunedDecisionIds);
        const remaining = seen.decisions.items.filter((item) => !pruned.has(item.id));
        if (remaining.length > 0) {
          seen.decisions = { ...seen.decisions, items: remaining };
        } else {
          delete seen.decisions;
        }
      }
      clearCareApplyingIds(seen, pr.prunedDecisionIds);
    }
    const result = results.get(pr.key);
    if (!result) {
      continue;
    }
    if (pr.ft && result.inEpic === true && !state.global.epicFts.includes(pr.ft)) {
      state.global.epicFts.push(pr.ft);
    }
    if (pr.ft && result.inEpic === false && !state.global.outsideFts.includes(pr.ft)) {
      state.global.outsideFts.push(pr.ft);
    }
    seen.sha = pr.sha;
    for (const thread of pr.threads) {
      if (thread.id in result.threads) {
        seen.threads[thread.id] = thread.lastId;
      }
    }
    for (const comment of pr.conversation) {
      if (comment.id in result.threads) {
        seen.conversation[comment.id] = comment.version;
      }
    }
    if (pr.pending.includes("ci")) {
      seen.ciSeen = { sha: pr.sha, failures: pr.checks.failures };
    }
    // Pending may already be cleared when the agent reported conflict resolved this round.
    if (pr.pending.includes("conflict") || result.conflict === "resolved" || result.conflict === "aborted") {
      seen.conflictSha = pr.sha;
    }
    if (pr.pending.includes("changes_requested")) {
      seen.changesRequestedSha = pr.sha;
    }
    if (pr.pending.includes("hygiene")) {
      seen.hygieneSha = pr.sha;
    }
    if (pr.pending.includes("no_ft")) {
      seen.noFtSha = pr.sha;
    }
    if (result.needsYou) {
      const staleTokens = collectStaleThreadTokens(pr);
      // A round that read the PR before an item was settled must not reopen it: its link is already settled.
      const settledLinks = new Set((seen.settled ?? []).flatMap((entry) => (entry.link ? [entry.link] : [])));
      const openLinks = new Set((seen.decisions?.items ?? []).flatMap((entry) => (entry.link ? [entry.link] : [])));
      const activeNeedsYou = result.needsYou.filter(
        (item) =>
          !isDecisionThreadStale(item, staleTokens) &&
          !(item.link && settledLinks.has(item.link) && !openLinks.has(item.link))
      );
      const previous = seen.decisions;
      const lastId = Math.max(previous?.lastId ?? 0, seen.lastDecisionId ?? 0);
      const withIds = assignDecisionIds(
        activeNeedsYou.map((item) => ({ ...item, draft: undefined })),
        previous?.items ?? [],
        lastId
      );
      const items = withIds.map((item, index) =>
        mergeOwnerFields(
          item,
          activeNeedsYou[index]?.draft,
          previous?.items ?? [],
          pr.decisions,
          now
        )
      );
      const usedId = Math.max(lastId, ...items.map((item) => idNumber(item.id)));
      if (usedId > 0) {
        seen.lastDecisionId = usedId;
      }
      const settled = pr.commands.flatMap((command) => {
        const item = pr.decisions.find((decision) => decision.id === command.id);
        return item && !items.some((open) => open.id === command.id)
          ? [{
              id: item.id,
              action: command.action,
              what: item.task ?? item.what,
              text: command.text,
              link: item.link,
              commentUrl: command.commentUrl,
              at: careIsoSeconds(now)
            }]
          : [];
      });
      if (settled.length > 0) {
        const ids = new Set(settled.map((item) => item.id));
        seen.settled = [...(seen.settled ?? []).filter((item) => !ids.has(item.id)), ...settled].slice(-SETTLED_MAX);
        clearCareApplyingIds(seen, [...ids]);
      }
      if (items.length > 0) {
        const hadItems = (previous?.items.length ?? 0) > 0;
        seen.decisions = {
          items,
          since: hadItems ? (previous?.since ?? null) : careIsoSeconds(now),
          remindedOn: hadItems ? (previous?.remindedOn ?? null) : today,
          waitCheckedOn: pr.pending.includes("recheck_wait")
            ? today
            : hadItems
              ? (previous?.waitCheckedOn ?? null)
              : null,
          lastId: usedId
        };
      } else {
        delete seen.decisions;
      }
    } else if (pr.pending.includes("recheck_wait") && seen.decisions) {
      seen.decisions.waitCheckedOn = today;
    }
    seen.last = result.summary;
  }

  for (const key of collection.closed) {
    const seen = prState(state, key);
    if (!seen.closed) {
      seen.closedAt = now.toISOString();
    }
    seen.closed = true;
  }
  return state;
}

/** After the DM went out: the daily reminder and the ready notice are not repeated. */
export function markCareNotified(state: CareState, collection: CareCollection, now: Date): CareState {
  const next: CareState = structuredClone(state);
  const today = careLocalDay(now);
  for (const pr of collection.prs) {
    const seen = next.prs[pr.key];
    if (pr.pending.includes("remind_decision") && seen?.decisions) {
      seen.decisions.remindedOn = today;
    }
    if (pr.pending.includes("notify_ready")) {
      prState(next, pr.key).readySha = pr.sha;
    }
  }
  return next;
}
