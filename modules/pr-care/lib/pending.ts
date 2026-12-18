import { careApplyingIdSet } from "@/modules/pr-care/lib/applying";
import { careLocalDay, careLocalHour } from "@/modules/pr-care/lib/care-time";
import {
  CARE_GDC_REVIEWER,
  CARE_REMINDER_HOUR,
  careCitedPrKeys,
  careFeedbackPending,
  careItemKind,
  isJustrackerRepo,
  type CareChecks,
  type CareContext,
  type CareDecisionItem,
  type CareGlobalState,
  type CarePending,
  type CarePr,
  type CarePrState,
  type CareRawPr,
  type CareState
} from "@/modules/pr-care/lib/domain";
import { parsePrDecisionCommands } from "@/modules/pr-decisions/lib/pr-decisions-commands";
import { repositoriesMatch } from "@/modules/prs/lib/repository-actions";

const OK_STATES = new Set(["SUCCESS", "NEUTRAL", "SKIPPED"]);
const FAILED_STATES = new Set([
  "FAILURE",
  "ERROR",
  "TIMED_OUT",
  "CANCELLED",
  "ACTION_REQUIRED",
  "STARTUP_FAILURE"
]);

export function summarizeChecks(
  rollup: ReadonlyArray<{
    conclusion?: string | null;
    state?: string | null;
    status?: string | null;
    name?: string | null;
    context?: string | null;
  }>
): CareChecks {
  const checks: CareChecks = { ok: 0, failed: 0, pending: 0, failures: [] };
  for (const check of rollup) {
    const state = (check.conclusion || check.state || check.status || "").toUpperCase();
    if (OK_STATES.has(state)) {
      checks.ok += 1;
    } else if (FAILED_STATES.has(state)) {
      checks.failed += 1;
      checks.failures.push(check.name || check.context || "?");
    } else {
      checks.pending += 1;
    }
  }
  checks.failures.sort();
  return checks;
}

/** Gives the next free `D<n>` to items that have none. */
export function withDecisionIds<T extends { id?: string }>(items: readonly T[]): Array<T & { id: string }> {
  let next =
    Math.max(0, ...items.map((item) => (/^D\d+$/i.test(item.id ?? "") ? Number(item.id!.slice(1)) : 0))) + 1;
  return items.map((item) => (item.id ? { ...item, id: item.id } : { ...item, id: `D${next++}` }));
}

export function careContext(pr: Pick<CareRawPr, "repo" | "ft">, global: CareGlobalState): CareContext | null {
  if (isJustrackerRepo(pr.repo)) {
    return "justracker";
  }
  if (pr.ft && global.epicFts.includes(pr.ft)) {
    return "gdc";
  }
  if (pr.ft && global.outsideFts.includes(pr.ft)) {
    return "other";
  }
  return null;
}

const LEO_REVIEWED = new Set(["COMMENTED", "CHANGES_REQUESTED", "APPROVED"]);

function reviewInstant(value: string | undefined): number | null {
  if (!value) {
    return null;
  }
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : parsed;
}

/** True when this commit is a non-merge by the PR author strictly after Leo's latest review. */
function qualifiesForRerequest(
  commit: { committedAt: string; authorLogin: string; parentCount: number },
  author: string,
  reviewedAt: number
): boolean {
  if (commit.parentCount !== 1 || commit.authorLogin === "" || commit.authorLogin !== author) {
    return false;
  }
  const at = reviewInstant(commit.committedAt);
  return at !== null && at > reviewedAt;
}

export function needsReviewer(
  pr: Pick<CarePr, "review" | "context" | "requestedReviewers" | "reviews" | "reviewSubmittedAt" | "headCommits"> &
    Partial<Pick<CarePr, "decisions">>,
  author: string
): boolean {
  if (pr.decisions?.some((item) => item.blocking === true)) {
    return false;
  }
  if (pr.context === "gdc") {
    const state = pr.reviews[CARE_GDC_REVIEWER];
    const reviewedAt = reviewInstant(pr.reviewSubmittedAt?.[CARE_GDC_REVIEWER]);
    if (LEO_REVIEWED.has(state ?? "") && reviewedAt !== null && pr.headCommits !== undefined) {
      if (pr.requestedReviewers.includes(CARE_GDC_REVIEWER)) {
        return false;
      }
      if (pr.review === "APPROVED" && state !== "APPROVED") {
        return false;
      }
      return pr.headCommits.some((commit) => qualifiesForRerequest(commit, author, reviewedAt));
    }
    if (pr.review === "APPROVED") {
      return false;
    }
    return (
      !pr.requestedReviewers.includes(CARE_GDC_REVIEWER) &&
      !["CHANGES_REQUESTED", "APPROVED"].includes(state ?? "")
    );
  }
  if (pr.review === "APPROVED") {
    return false;
  }
  if (pr.context === "justracker") {
    return pr.requestedReviewers.length === 0 && Object.keys(pr.reviews).length === 0;
  }
  return false;
}

function sameList(a: readonly string[] | undefined, b: readonly string[]): boolean {
  return a !== undefined && a.length === b.length && a.every((value, index) => value === b[index]);
}

function shouldRecheckWait(
  items: readonly CareDecisionItem[],
  seen: CarePrState,
  now: Date,
  closedKeys: ReadonlySet<string>
): boolean {
  const waits = items.filter((item) => careItemKind(item) === "wait");
  if (waits.length === 0) {
    return false;
  }
  const cited = waits.flatMap((item) => careCitedPrKeys(item.what, item.task, item.proposal, item.link));
  if (cited.some((key) => closedKeys.has(key))) {
    return true;
  }
  return (
    careLocalHour(now) >= CARE_REMINDER_HOUR && seen.decisions?.waitCheckedOn !== careLocalDay(now)
  );
}

const DISCUSSION_ANCHOR_RE = /#(discussion_r\d+)\b/i;

function staleThreadToken(url: string): string {
  const trimmed = url.trim();
  const match = trimmed.match(DISCUSSION_ANCHOR_RE);
  return match ? match[1].toLowerCase() : trimmed;
}

/** Normalized tokens for review threads that are resolved or outdated on this PR. */
export function collectStaleThreadTokens(
  raw: Pick<CareRawPr, "threads" | "staleThreadUrls">
): Set<string> {
  const tokens = new Set<string>();
  for (const url of raw.staleThreadUrls ?? []) {
    if (url.trim()) {
      tokens.add(staleThreadToken(url));
    }
  }
  for (const thread of raw.threads) {
    if (thread.outdated && thread.url.trim()) {
      tokens.add(staleThreadToken(thread.url));
    }
  }
  return tokens;
}

/** True when a decision item points to a review thread that is now resolved or outdated. */
export function isDecisionThreadStale(
  item: Pick<CareDecisionItem, "link">,
  staleTokens: ReadonlySet<string>
): boolean {
  if (!item.link || staleTokens.size === 0) {
    return false;
  }
  return staleTokens.has(staleThreadToken(item.link));
}

/** Applies the routine state to one PR: what is new, what waits and what the round still owes. */
export function computeCarePr(
  raw: CareRawPr,
  state: CareState,
  author: string,
  now: Date,
  closedKeys: ReadonlySet<string> = new Set()
): CarePr {
  const seen: CarePrState = state.prs[raw.key] ?? { threads: {}, conversation: {} };
  const context = careContext(raw, state.global);
  const allDecisions: CareDecisionItem[] = withDecisionIds(seen.decisions?.items ?? []);
  const staleTokens = collectStaleThreadTokens(raw);
  const decisions: CareDecisionItem[] = [];
  const prunedDecisionIds: string[] = [];
  for (const item of allDecisions) {
    if (isDecisionThreadStale(item, staleTokens)) {
      prunedDecisionIds.push(item.id);
    } else {
      decisions.push(item);
    }
  }
  const decisionsSince = seen.decisions?.since ?? null;
  const conversation = raw.conversation.filter(
    (comment) => comment.author !== author || (decisions.length > 0 && comment.version > (decisionsSince ?? ""))
  );

  const pr: CarePr = {
    ...raw,
    conversation,
    context,
    decisions,
    decisionsSince,
    ...(prunedDecisionIds.length > 0 ? { prunedDecisionIds } : {}),
    settled: seen.settled ?? [],
    openComments: raw.threads.map((thread) => ({
      url: thread.url,
      author: thread.author,
      bot: thread.bot,
      where: thread.line ? `${thread.path}:${thread.line}` : thread.path,
      text: thread.text.split(/\s+/).filter(Boolean).join(" ").slice(0, 200),
      withWhom: thread.awaitsReply ? "routine" : "reviewer"
    })),
    newConversation: [],
    commands: [],
    ready: false,
    pending: []
  };

  if (pr.ft === null && context === null) {
    pr.pending = seen.noFtSha !== pr.sha ? ["no_ft"] : [];
    return pr;
  }

  const pending: CarePending[] = [];
  if (context === null) {
    pending.push("classify");
  }
  const newThreads = pr.threads.filter((thread) => thread.awaitsReply && seen.threads?.[thread.id] !== thread.lastId);
  pr.newConversation = conversation
    .filter((comment) => seen.conversation?.[comment.id] !== comment.version)
    .map((comment) => comment.id);

  const ids = decisions.map((item) => item.id);
  for (const comment of conversation) {
    if (comment.author === author && pr.newConversation.includes(comment.id)) {
      for (const command of parsePrDecisionCommands(comment.text, ids)) {
        pr.commands.push({ ...command, commentUrl: comment.url, known: ids.includes(command.id) });
      }
    }
  }
  if (pr.commands.length > 0) {
    pending.push("decision");
  }
  const applyingIds = careApplyingIdSet(seen, now);
  if (decisions.some((item) => careFeedbackPending(item) && !applyingIds.has(item.id))) {
    pending.push("manual_feedback");
  }
  if (pr.ft && seen.laneSeen !== `${pr.ft}|${pr.draft}`) {
    pending.push("lane");
  }
  if (newThreads.length > 0 || pr.newConversation.length > 0) {
    pending.push("comments");
  }
  if (
    decisions.length > 0 &&
    careLocalHour(now) >= CARE_REMINDER_HOUR &&
    seen.decisions?.remindedOn !== careLocalDay(now)
  ) {
    pending.push("remind_decision");
  }
  if (shouldRecheckWait(decisions, seen, now, closedKeys)) {
    pending.push("recheck_wait");
  }
  if (pr.mergeable === "CONFLICTING" && seen.conflictSha !== pr.sha) {
    pending.push("conflict");
  }
  if (pr.draft) {
    pr.pending = pending;
    return pr;
  }

  if (pr.checks.failed > 0 && !(seen.ciSeen?.sha === pr.sha && sameList(seen.ciSeen?.failures, pr.checks.failures))) {
    pending.push("ci");
  }
  if (pr.review === "CHANGES_REQUESTED" && seen.changesRequestedSha !== pr.sha) {
    pending.push("changes_requested");
  }
  const noAssignee = !pr.assignees.includes(author);
  const noReviewer = needsReviewer(pr, author);
  const noCard = context === "gdc" && !pr.bodyHasCard;
  if ((noAssignee || noReviewer || !pr.titleHasFt || noCard) && (seen.hygieneSha !== pr.sha || noAssignee || noReviewer)) {
    pending.push("hygiene");
  }
  pr.ready =
    pr.mergeable === "MERGEABLE" &&
    pr.review === "APPROVED" &&
    pr.threads.length === 0 &&
    decisions.length === 0 &&
    pr.newConversation.length === 0 &&
    pr.checks.failed === 0 &&
    pr.checks.pending === 0;
  if (pr.ready && seen.readySha !== pr.sha) {
    pending.push("notify_ready");
  }
  pr.pending = pending;
  return pr;
}

export type CareCollection = {
  prs: CarePr[];
  /** Keys with something pending; `["lane_daily"]` when only the daily lane check is due. */
  attention: string[];
  closed: string[];
  laneDaily: boolean;
};

/**
 * Whether a tracked PR key may be treated as closed when missing from this round's open set.
 * - `careSlugs === undefined`: legacy (any missing key can close) — used by older call sites/tests.
 * - empty `careSlugs`: never close (no Cuidar repos → empty collect must not mass-merge the dash).
 * - otherwise: only keys whose repo is care-enabled (they would have been collected if still open).
 */
export function careKeyEligibleForClosed(key: string, careSlugs: readonly string[] | undefined): boolean {
  if (careSlugs === undefined) {
    return true;
  }
  if (careSlugs.length === 0) {
    return false;
  }
  const repo = key.includes("#") ? key.slice(0, key.indexOf("#")) : key;
  return careSlugs.some((slug) => repositoriesMatch(repo, slug));
}

export function buildCareCollection(
  raws: readonly CareRawPr[],
  state: CareState,
  author: string,
  now: Date,
  careSlugs?: readonly string[]
): CareCollection {
  const open = new Set(raws.map((raw) => raw.key));
  const closed = Object.entries(state.prs)
    .filter(([key, value]) => !open.has(key) && !value.closed && careKeyEligibleForClosed(key, careSlugs))
    .map(([key]) => key);
  const closedKeys = new Set(closed);
  const prs = raws.map((raw) => computeCarePr(raw, state, author, now, closedKeys));
  const laneDaily = careLocalHour(now) >= CARE_REMINDER_HOUR && state.global.laneDay !== careLocalDay(now);
  let attention = prs.filter((pr) => pr.pending.length > 0).map((pr) => pr.key);
  if (laneDaily && attention.length === 0) {
    attention = ["lane_daily"];
  }
  return { prs, attention, closed, laneDaily };
}
