import { ptBR } from "@/modules/messages/pt-BR";
import type {
  AiReviewActiveCycle,
  AiReviewActiveCyclePr,
  AiReviewRunStatus,
  PrAiReviewRunDto
} from "@/modules/pr-ai-review/lib/domain";

const copy = ptBR.aiReview;

export type AiReviewBadgeKind =
  | "running"
  | "approve"
  | "comment"
  | "request_changes"
  | "failed"
  | "stale"
  | "skipped"
  | "none";

export type AiReviewBadge = { kind: AiReviewBadgeKind; label: string | null; detail: string | null };

const JUSTIFICATION_KINDS = new Set<AiReviewBadgeKind>(["skipped", "comment", "request_changes", "stale"]);

/** First line of the agent output, shown on the card when the outcome is not a plain approval. */
export function aiReviewJustification(stdout: string | null | undefined): string | null {
  const line = stdout?.split("\n").map((part) => part.trim()).find(Boolean) ?? "";
  if (!line) {
    return null;
  }
  return line.length > 180 ? `${line.slice(0, 179)}…` : line;
}

/** Pill modifier classes (globals.css), shared by the card badge and the logs sheet. */
export const AI_REVIEW_BADGE_CLASS: Record<Exclude<AiReviewBadgeKind, "none">, string> = {
  running: "review-queue-card__ai--running",
  approve: "review-queue-card__ai--approve",
  comment: "review-queue-card__ai--comment",
  request_changes: "review-queue-card__ai--changes",
  failed: "review-queue-card__ai--failed",
  stale: "review-queue-card__ai--stale",
  skipped: "review-queue-card__ai--skipped"
};

function sameUrl(left: string, right: string): boolean {
  return left.replace(/\/+$/, "").toLowerCase() === right.replace(/\/+$/, "").toLowerCase();
}

export function runsForPr(runs: PrAiReviewRunDto[], prUrl: string): PrAiReviewRunDto[] {
  return runs
    .filter((run) => sameUrl(run.prUrl, prUrl))
    .sort((left, right) => Date.parse(right.startedAt) - Date.parse(left.startedAt));
}

/**
 * What the card shows about the AI: a running run wins; otherwise the latest run decides.
 * A verdict on a head that is no longer the PR head is stale.
 */
export function aiReviewBadgeFor(runs: PrAiReviewRunDto[], prUrl: string, headSha: string | undefined): AiReviewBadge {
  const mine = runsForPr(runs, prUrl);
  if (mine.some((run) => run.status === "running")) {
    return { kind: "running", label: copy.badgeRunning, detail: null };
  }
  const latest = mine[0];
  if (!latest) {
    return { kind: "none", label: null, detail: null };
  }
  if (latest.status === "failed") {
    return { kind: "failed", label: copy.badgeFailed, detail: null };
  }
  if (!latest.verdict) {
    // Succeeded without posting a GitHub review (unchanged-SHA skip, etc.).
    return { kind: "skipped", label: copy.badgeSkipped, detail: aiReviewJustification(latest.stdout) };
  }
  if (headSha && latest.headSha && latest.headSha !== headSha) {
    return { kind: "stale", label: copy.badgeStale, detail: aiReviewJustification(latest.stdout) };
  }
  const kind = latest.verdict === "APPROVE" ? "approve" : latest.verdict === "COMMENT" ? "comment" : "request_changes";
  const detail = JUSTIFICATION_KINDS.has(kind) ? aiReviewJustification(latest.stdout) : null;
  return { kind, label: copy.badgeVerdict[latest.verdict], detail };
}

export function hasRunningAiReviewRun(runs: PrAiReviewRunDto[]): boolean {
  return runs.some((run) => run.status === "running");
}

export function aiReviewRunLabel(run: Pick<PrAiReviewRunDto, "repository" | "prNumber">): string {
  const slash = run.repository.lastIndexOf("/");
  const repo = slash === -1 ? run.repository : run.repository.slice(slash + 1);
  return `${repo}#${run.prNumber}`;
}

export function aiReviewStatusLabel(status: AiReviewRunStatus): string {
  if (status === "running") {
    return copy.statusRunning;
  }
  return status === "succeeded" ? copy.statusSucceeded : copy.statusFailed;
}

/** Outcome line for the end toast and the logs list. */
export function aiReviewOutcomeLabel(run: Pick<PrAiReviewRunDto, "status" | "verdict">): string {
  if (run.status === "failed") {
    return copy.statusFailed;
  }
  if (run.status === "running") {
    return copy.statusRunning;
  }
  return run.verdict ? copy.verdictLabel[run.verdict] : copy.noVerdict;
}

/** Badge kind for a single run in the logs sheet (same palette as the card badge). */
export function aiReviewRunBadgeKind(run: Pick<PrAiReviewRunDto, "status" | "verdict">): AiReviewBadgeKind {
  if (run.status === "running") {
    return "running";
  }
  if (run.status === "failed") {
    return "failed";
  }
  if (run.verdict === "APPROVE") {
    return "approve";
  }
  if (run.verdict === "COMMENT") {
    return "comment";
  }
  if (run.verdict === "REQUEST_CHANGES") {
    return "request_changes";
  }
  return run.status === "succeeded" ? "skipped" : "none";
}

/** "38 s", "4 min 12 s", "1 h 3 min"; null while the run has no end. */
export function formatAiReviewDuration(startedAt: string, finishedAt: string | null): string | null {
  if (!finishedAt) {
    return null;
  }
  const totalSeconds = Math.max(0, Math.round((Date.parse(finishedAt) - Date.parse(startedAt)) / 1000));
  if (!Number.isFinite(totalSeconds)) {
    return null;
  }
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return minutes > 0 ? `${hours} h ${minutes} min` : `${hours} h`;
  }
  if (minutes > 0) {
    return seconds > 0 ? `${minutes} min ${seconds} s` : `${minutes} min`;
  }
  return `${seconds} s`;
}

/** Last cycle = the newest run that belongs to a cycle, with how many PRs that cycle reviewed. */
export function lastCycleSummary(runs: PrAiReviewRunDto[]): { startedAt: string; count: number } | null {
  const latest = [...runs]
    .filter((run) => run.cycleId)
    .sort((left, right) => Date.parse(right.startedAt) - Date.parse(left.startedAt))[0];
  if (!latest) {
    return null;
  }
  const cycleRuns = runs.filter((run) => run.cycleId === latest.cycleId);
  const startedAt = cycleRuns.reduce(
    (earliest, run) => (Date.parse(run.startedAt) < Date.parse(earliest) ? run.startedAt : earliest),
    latest.startedAt
  );
  return { startedAt, count: cycleRuns.length };
}

/** Live countdown label until nextRunAt; "agora" when due or overdue. */
export function formatAiReviewCountdown(nextRunAt: string, now: Date = new Date()): string {
  const remainingMs = Date.parse(nextRunAt) - now.getTime();
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) {
    return copy.countdownNow;
  }
  const totalSeconds = Math.ceil(remainingMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return minutes > 0 ? copy.countdownIn(`${hours} h ${minutes} min`) : copy.countdownIn(`${hours} h`);
  }
  if (minutes > 0) {
    return seconds > 0 ? copy.countdownIn(`${minutes} min ${seconds} s`) : copy.countdownIn(`${minutes} min`);
  }
  return copy.countdownIn(`${seconds} s`);
}

export type AiReviewCycleProgress = {
  total: number;
  completed: number;
  remaining: number;
  current: { repository: string; number: number; title: string } | null;
};

function shortRepo(repository: string): string {
  const slash = repository.lastIndexOf("/");
  return slash === -1 ? repository : repository.slice(slash + 1);
}

/** Label for the PR currently under review in the live panel. */
export function aiReviewCurrentPrLabel(pr: { repository: string; number: number; title: string }): string {
  const title = pr.title.trim();
  const head = `${shortRepo(pr.repository)}#${pr.number}`;
  return title ? `${head} · ${title}` : head;
}

/**
 * Progress of the active cycle from its snapshot and the runs that share its id.
 * Without a snapshot, falls back to a lone running run (single-PR force).
 */
export function aiReviewCycleProgress(
  activeCycle: AiReviewActiveCycle | null,
  runs: PrAiReviewRunDto[]
): AiReviewCycleProgress | null {
  const running = runs.find((run) => run.status === "running");
  if (activeCycle) {
    const cycleRuns = runs.filter((run) => run.cycleId === activeCycle.id);
    const completed = cycleRuns.filter((run) => run.status === "succeeded" || run.status === "failed").length;
    const total = activeCycle.prs.length;
    const currentFromRun = running
      ? { repository: running.repository, number: running.prNumber, title: running.prTitle }
      : null;
    const nextQueued: AiReviewActiveCyclePr | undefined =
      !currentFromRun && completed < total ? activeCycle.prs[completed] : undefined;
    const current = currentFromRun ?? (nextQueued
      ? { repository: nextQueued.repository, number: nextQueued.number, title: nextQueued.title }
      : null);
    return {
      total,
      completed,
      remaining: Math.max(0, total - completed - (running ? 1 : 0)),
      current
    };
  }
  if (running) {
    return {
      total: 1,
      completed: 0,
      remaining: 0,
      current: { repository: running.repository, number: running.prNumber, title: running.prTitle }
    };
  }
  return null;
}

const startNotifiedRunIds = new Set<string>();

export function resetAiReviewStartNotificationsForTests(): void {
  startNotifiedRunIds.clear();
}

/** Returns true the first time a run id is seen; later calls return false. */
export function claimAiReviewStartNotification(runId: string): boolean {
  if (startNotifiedRunIds.has(runId)) {
    return false;
  }
  startNotifiedRunIds.add(runId);
  return true;
}

export function seedAiReviewStartNotifications(runIds: string[]): void {
  for (const id of runIds) {
    startNotifiedRunIds.add(id);
  }
}
