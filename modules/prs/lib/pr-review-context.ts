import type { MonitoredPrRaw, PrReviewContextRecord, PrReviewContextReview } from "@/modules/prs/lib/domain";

function compareText(left: string, right: string): number {
  if (left === right) {
    return 0;
  }
  return left < right ? -1 : 1;
}

function compareReviews(left: PrReviewContextReview, right: PrReviewContextReview): number {
  return (
    compareText(left.submittedAt, right.submittedAt) ||
    compareText(left.login, right.login) ||
    compareText(left.state, right.state)
  );
}

function compareRecords(left: PrReviewContextRecord, right: PrReviewContextRecord): number {
  return compareText(left.repository, right.repository) || left.number - right.number;
}

/**
 * Builds the review snapshot persisted by the sync. The same set of PRs always
 * serializes to the same bytes, so the cache repository can skip the rewrite:
 *
 * - keys are written in one fixed order and nothing depends on the clock;
 * - PRs and reviews are sorted here instead of trusting the order of the
 *   GitHub pages or of the repository list;
 * - the review `body` stays out. Readers of this snapshot only use who reviewed,
 *   when and with which state, while the body was about 90% of the stored JSON
 *   and changed whenever any review text on any open PR was edited.
 */
export function buildPrReviewContext(prs: readonly MonitoredPrRaw[]): PrReviewContextRecord[] {
  return prs
    .map((pr) => ({
      id: pr.id,
      number: pr.number,
      title: pr.title,
      url: pr.url,
      repository: pr.repository,
      authorLogin: pr.authorLogin ?? "",
      reviews: pr.reviews
        .map((review) => ({
          login: review.login,
          state: review.state,
          submittedAt: review.submittedAt
        }))
        .sort(compareReviews)
    }))
    .sort(compareRecords);
}
