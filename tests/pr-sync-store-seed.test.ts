// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PrApiSuccess } from "@/modules/prs/lib/domain";
import { prMonitorStore, resetPrSyncStores } from "@/modules/prs/lib/pr-sync-stores";

function snapshotAt(fetchedAt: string): PrApiSuccess {
  return { status: "ok", data: [], fetchedAt, githubLogin: "octocat" };
}

describe("SyncDatasetStore.seed", () => {
  afterEach(() => {
    resetPrSyncStores();
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it("starts from the server snapshot without touching localStorage", () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const seed = snapshotAt("2026-01-02T10:00:00.000Z");

    const serverSnapshot = prMonitorStore.seed(seed);

    expect(serverSnapshot).toEqual({ response: seed, lastOk: seed, loading: false, isFetching: false });
    expect(prMonitorStore.getSnapshot().response).toBe(seed);
    expect(prMonitorStore.getSnapshot().loading).toBe(false);
    expect(setItem).not.toHaveBeenCalled();
  });

  it("replaces an older localStorage copy with the server snapshot", () => {
    window.localStorage.setItem("pr-flow:last-sync", JSON.stringify(snapshotAt("2026-01-02T09:00:00.000Z")));
    const seed = snapshotAt("2026-01-02T10:00:00.000Z");

    prMonitorStore.seed(seed);

    expect(prMonitorStore.getSnapshot().response).toBe(seed);
  });

  it("keeps newer data the store already holds", () => {
    const newer = snapshotAt("2026-01-02T11:00:00.000Z");
    window.localStorage.setItem("pr-flow:last-sync", JSON.stringify(newer));

    prMonitorStore.seed(snapshotAt("2026-01-02T10:00:00.000Z"));

    expect(prMonitorStore.getSnapshot().response).toEqual(newer);
  });

  it("notifies existing subscribers after the current render, not during it", async () => {
    const listener = vi.fn();
    const unsubscribe = prMonitorStore.subscribe(listener);

    prMonitorStore.seed(snapshotAt("2026-01-02T10:00:00.000Z"));
    expect(listener).not.toHaveBeenCalled();

    await Promise.resolve();
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
  });
});
