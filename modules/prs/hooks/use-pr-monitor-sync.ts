"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type { PrApiResponse } from "@/modules/prs/lib/domain";
import {
  PR_DATA_JUST_CONFIRMED_MS,
  prMonitorStore,
  refreshPrMonitor,
  watchPrDataset
} from "@/modules/prs/lib/pr-sync-stores";

/** `initialResponse`: snapshot read on the server, so the first paint already has data. */
export function usePrMonitorSync(initialResponse: PrApiResponse | null = null) {
  const [seeded] = useState(() => (initialResponse ? prMonitorStore.seed(initialResponse) : null));
  const getServerSnapshot = useCallback(
    () => seeded ?? prMonitorStore.getServerSnapshot(),
    [seeded]
  );
  const { response, loading, isFetching } = useSyncExternalStore(
    prMonitorStore.subscribe,
    prMonitorStore.getSnapshot,
    getServerSnapshot
  );

  const load = useCallback(() => prMonitorStore.run("get"), []);
  const reload = useCallback(() => prMonitorStore.run("get", { silent: true }), []);

  useEffect(() => {
    if (seeded === null) {
      void prMonitorStore.run("get");
    } else {
      // Server data is already on screen: a seed the store took is fresh, so no request here.
      // One the store refused (it held something newer or unconfirmed) is revalidated quietly.
      void prMonitorStore.ensureFresh(PR_DATA_JUST_CONFIRMED_MS);
    }
    return watchPrDataset("monitor");
  }, [seeded]);

  return {
    response,
    loading,
    isFetching,
    refresh: refreshPrMonitor,
    load,
    reload
  };
}
