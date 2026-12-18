import { loadCarePrState } from "@/modules/pr-care/lib/repository";
import { loadPrMonitorCacheAllowStale } from "@/modules/prs/lib/pr-cache-repository";
import type { MonitoredPr } from "@/modules/prs/lib/domain";
import { PR_DECISIONS_OWNER } from "@/modules/pr-decisions/lib/pr-decisions-validation";

export type PrDecisionsReview =
  | { state: "approved"; by: string[] }
  | { state: "changes_requested"; by: string[] }
  | { state: "pending_review"; by: string[] }
  | { state: "no_reviewers" };

/** What the page header shows about the PR; every field is optional on a cold cache. */
export type PrDecisionsHeader = {
  title: string | null;
  review: PrDecisionsReview | null;
  /** Head commit the PR care routine last saw. */
  sha: string | null;
};

/**
 * Review line from who did what, not from `statusGeral`: that one reads "no_reviewers" once
 * nobody is left pending, even on a PR someone approved.
 */
export function prDecisionsReviewFromMonitor(pr: MonitoredPr): PrDecisionsReview {
  if (pr.solicitouAlteracoes.length > 0) {
    return { state: "changes_requested", by: pr.solicitouAlteracoes };
  }
  if (pr.aprovou.length > 0) {
    return { state: "approved", by: pr.aprovou };
  }
  if (pr.pendente.length > 0) {
    return { state: "pending_review", by: pr.pendente };
  }
  return { state: "no_reviewers" };
}

export type PrDecisionsHeaderDeps = {
  loadMonitor?: () => Promise<{ data: MonitoredPr[] } | null>;
  loadCareState?: (key: string) => Promise<{ sha?: string } | null>;
};

/** Header data from local caches only (no gh call). Never throws. */
export async function loadPrDecisionsHeader(
  repo: string,
  pr: number,
  deps: PrDecisionsHeaderDeps = {}
): Promise<PrDecisionsHeader> {
  const [monitor, care] = await Promise.all([
    (deps.loadMonitor ?? loadPrMonitorCacheAllowStale)().catch(() => null),
    (deps.loadCareState ?? loadCarePrState)(`${repo}#${pr}`).catch(() => null)
  ]);
  const full = `${PR_DECISIONS_OWNER}/${repo}`.toLowerCase();
  const cached = monitor?.data.find(
    (item) => item.number === pr && [full, repo.toLowerCase()].includes(item.repository.toLowerCase())
  );
  return {
    title: cached?.title ?? null,
    review: cached ? prDecisionsReviewFromMonitor(cached) : null,
    sha: care?.sha ?? null
  };
}
