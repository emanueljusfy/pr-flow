import type { ReviewerQueuePr } from "@/modules/prs/lib/domain";
import { repositoriesMatch } from "@/modules/prs/lib/repository-actions";

/** Per-repo AI review allowlist. Empty `repositories` means no review filter (caller falls back). */
export type CandidateFilter = {
  repositories: Array<{ repository: string; authorLogins: string[] }>;
};

export type ReviewedHead = { prUrl: string; headSha: string };

/** Empty list admits any author. Comparison ignores case and a leading `@`. */
export function matchesAuthor(authorLogin: string | undefined, authorLogins: string[]): boolean {
  const allowed = authorLogins.map((login) => login.trim().replace(/^@/, "").toLowerCase()).filter(Boolean);
  if (allowed.length === 0) {
    return true;
  }
  if (!authorLogin) {
    return false;
  }
  const normalized = authorLogin.trim().replace(/^@/, "").toLowerCase();
  return allowed.includes(normalized);
}

export function findReviewFilterForRepository(
  repository: string,
  filter: CandidateFilter
): { repository: string; authorLogins: string[] } | null {
  return (
    filter.repositories.find((entry) => repositoriesMatch(entry.repository, repository)) ?? null
  );
}

export function matchesRepositoryReviewFilter(
  repository: string,
  authorLogin: string | undefined,
  filter: CandidateFilter
): boolean {
  const entry = findReviewFilterForRepository(repository, filter);
  if (!entry) {
    return false;
  }
  return matchesAuthor(authorLogin, entry.authorLogins);
}

function headKey(prUrl: string, headSha: string): string {
  return `${prUrl.toLowerCase().replace(/\/+$/, "")}@${headSha.toLowerCase()}`;
}

/**
 * Queue PRs the cycle reviews: pending/dismissed always, plus reviewed when the head moved
 * (GitHub may keep APPROVED without dismissing while branch protection still needs a fresh
 * review on the latest push). Not draft, inside the per-repo author filter, and without a
 * finished AI attempt on the current head.
 *
 * When `filter.repositories` is empty, repo/author gates are skipped (queue membership already
 * applied the fallback).
 */
export function selectAiReviewCandidates(
  queue: ReviewerQueuePr[],
  filter: CandidateFilter,
  reviewedHeads: ReviewedHead[]
): ReviewerQueuePr[] {
  const reviewed = new Set(reviewedHeads.map((head) => headKey(head.prUrl, head.headSha)));
  const hasRepoFilter = filter.repositories.length > 0;
  return queue.filter((pr) => {
    // Reviewed with unknown head cannot detect movement — avoid re-reviewing every cycle.
    if (pr.myReviewStatus === "reviewed" && !pr.headSha) {
      return false;
    }
    if (pr.isDraft) {
      return false;
    }
    if (hasRepoFilter && !matchesRepositoryReviewFilter(pr.repository, pr.authorLogin, filter)) {
      return false;
    }
    if (pr.headSha && reviewed.has(headKey(pr.url, pr.headSha))) {
      return false;
    }
    return true;
  });
}
