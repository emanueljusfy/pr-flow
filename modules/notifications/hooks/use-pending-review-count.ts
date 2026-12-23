"use client";

import { useSyncExternalStore } from "react";
import { prReviewerQueueStore } from "@/modules/prs/lib/pr-sync-stores";

function countPendingReviews(): number {
  const queue = prReviewerQueueStore.getSnapshot().lastOk;
  return queue ? queue.data.filter((pr) => pr.myReviewStatus === "pending").length : 0;
}

function serverPendingReviews(): number {
  return 0;
}

/** Pending reviews in the shared reviewer queue; re-renders only when the number changes. */
export function usePendingReviewCount(): number {
  return useSyncExternalStore(prReviewerQueueStore.subscribe, countPendingReviews, serverPendingReviews);
}
