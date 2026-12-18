import type { MonitoredPr, MonitoredPrRaw, PrReview } from "@/modules/prs/lib/domain";
import { isBlockingCommentedReview } from "@/modules/prs/lib/core/blocking-commented-review";
import {
  buildExcludedReviewLogins,
  filterExcludedLogins,
  isExcludedFromReviewCalculation
} from "@/modules/prs/lib/core/excluded-reviewers";
import { getPrStatus } from "@/modules/prs/lib/core/pr-status";
import { isReadyToMerge } from "@/modules/prs/lib/core/ready-to-merge";
import { buildSolicitedReviewerSet } from "@/modules/prs/lib/core/solicited-reviewers";

const VALID_REVIEW_STATES = new Set(["COMMENTED", "APPROVED", "CHANGES_REQUESTED"]);

function isEmptyCommentedReply(review: PrReview): boolean {
  return review.state === "COMMENTED" && typeof review.body === "string" && review.body.trim() === "";
}

function isBlockingComment(review: PrReview): boolean {
  return review.state === "COMMENTED" && typeof review.body === "string" && isBlockingCommentedReview(review.body);
}

function getLatestReviewPerLogin(reviews: PrReview[]): Map<string, PrReview> {
  const sortedReviews = [...reviews].sort((a, b) => {
    const left = Date.parse(a.submittedAt);
    const right = Date.parse(b.submittedAt);
    return left - right;
  });

  const latestByLogin = new Map<string, PrReview>();
  for (const review of sortedReviews) {
    if (isEmptyCommentedReply(review) && latestByLogin.has(review.login)) {
      continue;
    }
    latestByLogin.set(review.login, review);
  }

  return latestByLogin;
}

const DECISION_REVIEW_STATES = new Set(["APPROVED", "CHANGES_REQUESTED", "DISMISSED"]);

/**
 * Logins whose latest decision was dismissed. A blocking COMMENTED replaces that only
 * while it is the standing review. A later non-blocking comment puts the dismissal back.
 */
function getDismissedReviewers(reviews: PrReview[], latestByLogin: Map<string, PrReview>): Set<string> {
  const latestDecision = getLatestReviewPerLogin(reviews.filter((review) => DECISION_REVIEW_STATES.has(review.state)));
  const dismissed = new Set<string>();
  for (const [login, review] of latestDecision) {
    if (review.state !== "DISMISSED") {
      continue;
    }
    const standing = latestByLogin.get(login);
    if (standing && isBlockingComment(standing)) {
      continue;
    }
    dismissed.add(login);
  }
  return dismissed;
}

function withoutExcludedReviews(reviews: PrReview[], excluded: Set<string>): PrReview[] {
  return reviews.filter((review) => !isExcludedFromReviewCalculation(review.login, excluded));
}

export function aggregateReviewerStatus(pr: MonitoredPrRaw): MonitoredPr {
  const excluded = buildExcludedReviewLogins(pr.authorLogin);
  const reviews = withoutExcludedReviews(pr.reviews, excluded);
  const latestByLogin = getLatestReviewPerLogin(reviews);
  const dismissedSet = getDismissedReviewers(reviews, latestByLogin);
  const pendingRequests = filterExcludedLogins(pr.requestedReviewers, excluded);
  const solicitedSet = buildSolicitedReviewerSet(pendingRequests, latestByLogin, excluded);
  for (const login of dismissedSet) {
    solicitedSet.add(login);
  }
  const avaliou = Array.from(latestByLogin.entries())
    .filter(([, review]) => VALID_REVIEW_STATES.has(review.state))
    .map(([login]) => login);
  const naoAvaliou: string[] = [];
  const aprovou: string[] = [];
  const solicitouAlteracoes: string[] = [];
  const pendente: string[] = [];
  const dismissed: string[] = [];

  for (const login of solicitedSet) {
    if (dismissedSet.has(login)) {
      dismissed.push(login);
      naoAvaliou.push(login);
      pendente.push(login);
      continue;
    }
    const review = latestByLogin.get(login);
    if (review && VALID_REVIEW_STATES.has(review.state)) {
      if (review.state === "APPROVED") {
        aprovou.push(login);
      } else if (review.state === "CHANGES_REQUESTED" || isBlockingComment(review)) {
        solicitouAlteracoes.push(login);
      }
      continue;
    }
    naoAvaliou.push(login);
    pendente.push(login);
  }

  const semReviewersSolicitados = pendingRequests.length === 0;
  const hasConflicts = Boolean(pr.hasConflicts);
  const hasUnresolvedComments = Boolean(pr.hasUnresolvedComments);
  const readyToMerge = isReadyToMerge({
    requestedReviewersCount: solicitedSet.size,
    pendingReviewersCount: pendente.length,
    requestedChangesCount: solicitouAlteracoes.length,
    hasConflicts,
    hasUnresolvedComments
  });
  const statusGeral = getPrStatus({
    readyToMerge,
    semReviewersSolicitados,
    requestedChangesCount: solicitouAlteracoes.length,
    pendingReviewersCount: pendente.length,
    requestedReviewersCount: solicitedSet.size
  });

  return {
    id: pr.id,
    number: pr.number,
    title: pr.title,
    url: pr.url,
    repository: pr.repository,
    createdAt: pr.createdAt,
    ...(pr.baseRefName ? { baseRefName: pr.baseRefName } : {}),
    ...(pr.headRefName ? { headRefName: pr.headRefName } : {}),
    avaliou,
    naoAvaliou,
    semReviewersSolicitados,
    aprovou,
    solicitouAlteracoes,
    pendente,
    dismissed,
    requestedReviewersCount: solicitedSet.size,
    statusGeral,
    readyToMerge,
    hasConflicts,
    hasUnresolvedComments
  };
}
