"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type { ReviewerQueueApiResponse } from "@/modules/prs/lib/domain";
import {
  PR_DATA_JUST_CONFIRMED_MS,
  prReviewerQueueStore,
  refreshPrReviewerQueue,
  watchPrDataset
} from "@/modules/prs/lib/pr-sync-stores";

/** `initialResponse`: snapshot read on the server, so the first paint already has data. */
export function usePrReviewerQueueSync(initialResponse: ReviewerQueueApiResponse | null = null) {
  const [seeded] = useState(() =>
    initialResponse ? prReviewerQueueStore.seed(initialResponse) : null
  );
  const getServerSnapshot = useCallback(
    () => seeded ?? prReviewerQueueStore.getServerSnapshot(),
    [seeded]
  );
  const { response, loading, isFetching } = useSyncExternalStore(
    prReviewerQueueStore.subscribe,
    prReviewerQueueStore.getSnapshot,
    getServerSnapshot
  );

  const load = useCallback(() => prReviewerQueueStore.run("get"), []);
  const reload = useCallback(() => prReviewerQueueStore.run("get", { silent: true }), []);

  useEffect(() => {
    if (seeded === null) {
      void prReviewerQueueStore.run("get");
    } else {
      // Server data is already on screen: a seed the store took is fresh, so no request here.
      // One the store refused (it held something newer or unconfirmed) is revalidated quietly.
      void prReviewerQueueStore.ensureFresh(PR_DATA_JUST_CONFIRMED_MS);
    }
    return watchPrDataset("reviewerQueue");
  }, [seeded]);

  return {
    response,
    loading,
    isFetching,
    refresh: refreshPrReviewerQueue,
    load,
    reload
  };
}
