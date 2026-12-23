"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";
import {
  prReviewerQueueStore,
  refreshPrReviewerQueue,
  watchPrDataset
} from "@/modules/prs/lib/pr-sync-stores";

export function usePrReviewerQueueSync() {
  const { response, loading, isFetching } = useSyncExternalStore(
    prReviewerQueueStore.subscribe,
    prReviewerQueueStore.getSnapshot,
    prReviewerQueueStore.getServerSnapshot
  );

  const load = useCallback(() => prReviewerQueueStore.run("get"), []);
  const reload = useCallback(() => prReviewerQueueStore.run("get", { silent: true }), []);

  useEffect(() => {
    void prReviewerQueueStore.run("get");
    return watchPrDataset("reviewerQueue");
  }, []);

  return {
    response,
    loading,
    isFetching,
    refresh: refreshPrReviewerQueue,
    load,
    reload
  };
}
