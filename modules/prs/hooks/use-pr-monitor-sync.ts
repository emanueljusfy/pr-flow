"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { prMonitorStore, refreshPrMonitor, watchPrDataset } from "@/modules/prs/lib/pr-sync-stores";

export function usePrMonitorSync() {
  const { response, loading, isFetching } = useSyncExternalStore(
    prMonitorStore.subscribe,
    prMonitorStore.getSnapshot,
    prMonitorStore.getServerSnapshot
  );

  const load = useCallback(() => prMonitorStore.run("get"), []);
  const reload = useCallback(() => prMonitorStore.run("get", { silent: true }), []);

  useEffect(() => {
    void prMonitorStore.run("get");
    return watchPrDataset("monitor");
  }, []);

  return {
    response,
    loading,
    isFetching,
    refresh: refreshPrMonitor,
    load,
    reload
  };
}
