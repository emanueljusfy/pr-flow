import {
  CARE_APPLYING_STALE_MS,
  type CareApplying,
  type CarePr,
  type CarePrState,
  type CareState
} from "@/modules/pr-care/lib/domain";

export function isCareApplyingStale(applying: CareApplying | undefined, now: Date): boolean {
  if (!applying?.startedAt) {
    return false;
  }
  const started = Date.parse(applying.startedAt);
  if (Number.isNaN(started)) {
    return true;
  }
  return now.getTime() - started >= CARE_APPLYING_STALE_MS;
}

/** Drop stale or invalid `applying` on read/claim so a dead process does not block forever. */
export function clearStaleCareApplying(seen: CarePrState, now: Date): void {
  if (!seen.applying) {
    return;
  }
  if (isCareApplyingStale(seen.applying, now) || seen.applying.ids.length === 0) {
    delete seen.applying;
  }
}

export function careApplyingIdSet(seen: CarePrState | undefined, now: Date): Set<string> {
  if (!seen?.applying || isCareApplyingStale(seen.applying, now)) {
    return new Set();
  }
  return new Set(seen.applying.ids);
}

export function careSettledIdSet(seen: CarePrState | undefined): Set<string> {
  return new Set((seen?.settled ?? []).map((item) => item.id));
}

/** Ids from `posted` that are neither settled nor in a non-stale applying claim. */
export function claimableDecisionIds(
  posted: readonly string[],
  seen: CarePrState | undefined,
  now: Date
): string[] {
  const settled = careSettledIdSet(seen);
  const applying = careApplyingIdSet(seen, now);
  const out: string[] = [];
  for (const id of posted) {
    const normalized = id.toUpperCase();
    if (settled.has(normalized) || applying.has(normalized) || out.includes(normalized)) {
      continue;
    }
    out.push(normalized);
  }
  return out;
}

export function claimCareApplying(
  seen: CarePrState,
  ids: readonly string[],
  source: CareApplying["source"],
  now: Date
): void {
  clearStaleCareApplying(seen, now);
  const existing = seen.applying && !isCareApplyingStale(seen.applying, now) ? seen.applying.ids : [];
  const merged = [...new Set([...existing, ...ids.map((id) => id.toUpperCase())])];
  seen.applying = {
    ids: merged,
    startedAt: now.toISOString(),
    source: seen.applying && !isCareApplyingStale(seen.applying, now) ? seen.applying.source : source
  };
}

/** Remove specific ids from applying; delete the field when empty. */
export function clearCareApplyingIds(seen: CarePrState, ids: readonly string[]): void {
  if (!seen.applying) {
    return;
  }
  const drop = new Set(ids.map((id) => id.toUpperCase()));
  const remaining = seen.applying.ids.filter((id) => !drop.has(id));
  if (remaining.length === 0) {
    delete seen.applying;
    return;
  }
  seen.applying = { ...seen.applying, ids: remaining };
}

export function clearAllCareApplying(seen: CarePrState): void {
  delete seen.applying;
}

/**
 * Drop decision commands whose ids are claimed in applying (or settled), and drop `decision`
 * from pending when no command remains. Other agent pendings (conflict/ci/…) stay.
 * When every stripped command came from the only new conversation comments, also drop
 * `comments` so the aceito line does not force a second agent while those ids are applying.
 */
export function stripApplyingDecisionWork(pr: CarePr, seen: CarePrState | undefined, now: Date): CarePr {
  const blocked = new Set([...careApplyingIdSet(seen, now), ...careSettledIdSet(seen)]);
  if (blocked.size === 0 || pr.commands.length === 0) {
    return pr;
  }
  const originalCommands = pr.commands;
  const commands = originalCommands.filter((command) => !blocked.has(command.id.toUpperCase()));
  if (commands.length === originalCommands.length) {
    return pr;
  }
  let pending =
    commands.length === 0 ? pr.pending.filter((item) => item !== "decision") : pr.pending;
  if (commands.length === 0) {
    const claimedUrls = new Set(originalCommands.map((command) => command.commentUrl));
    const leftoverNew = pr.newConversation.filter((id) => {
      const comment = pr.conversation.find((entry) => entry.id === id);
      return Boolean(comment && !claimedUrls.has(comment.url));
    });
    if (leftoverNew.length === 0) {
      pending = pending.filter((item) => item !== "comments");
    }
  }
  return { ...pr, commands, pending };
}

/** Keep only commands whose ids are in `ids` (posted claim set); decision-apply pending is decision-only. */
export function keepDecisionCommands(pr: CarePr, ids: readonly string[]): CarePr {
  const allow = new Set(ids.map((id) => id.toUpperCase()));
  const commands = pr.commands.filter((command) => allow.has(command.id.toUpperCase()));
  return {
    ...pr,
    commands,
    pending: commands.length > 0 ? ["decision"] : []
  };
}

/** Persist claim into care state for one PR key. */
export function writeCareApplyingClaim(
  state: CareState,
  prKey: string,
  ids: readonly string[],
  source: CareApplying["source"],
  now: Date
): CareState {
  const next = structuredClone(state);
  const seen = (next.prs[prKey] ??= { threads: {}, conversation: {} });
  claimCareApplying(seen, ids, source, now);
  return next;
}
