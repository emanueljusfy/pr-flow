"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type { PrApiResponse } from "@/modules/prs/lib/domain";
import { prMonitorStore, refreshPrMonitor, watchPrDataset } from "@/modules/prs/lib/pr-sync-stores";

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
    // Server data is already on screen: only revalidate in the background.
    void prMonitorStore.run("get", { silent: seeded !== null });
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
