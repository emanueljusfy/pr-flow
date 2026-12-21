import type { CareLiveGraph, CareLiveSnapshot } from "@/modules/pr-care/lib/live-graph";
import { emptyCareLiveSnapshot } from "@/modules/pr-care/lib/live-graph";
import type { CareRoundStatus } from "@/modules/pr-care/lib/domain";
import { getLatestCareRoundSnapshot, updateCareRoundGraph } from "@/modules/pr-care/lib/repository";

type Subscriber = (snapshot: CareLiveSnapshot) => void;
type CareLiveHub = { current: CareLiveSnapshot; subscribers: Set<Subscriber> };

/**
 * Cron rounds run from the instrumentation bundle and the SSE/snapshot routes from the app bundle:
 * each gets its own copy of this module, so the hub must live on globalThis to be shared.
 */
const globalKey = "__prFlowCareLiveHub" as const;
type GlobalWithCareLive = typeof globalThis & { [globalKey]?: CareLiveHub };

function hub(): CareLiveHub {
  const scope = globalThis as GlobalWithCareLive;
  scope[globalKey] ??= { current: emptyCareLiveSnapshot(), subscribers: new Set() };
  return scope[globalKey];
}

/** In-process snapshot used by SSE; falls back to DB when memory is empty. */
export function getCareLiveMemory(): CareLiveSnapshot {
  return hub().current;
}

export async function getCareLiveSnapshot(): Promise<CareLiveSnapshot> {
  const { current } = hub();
  if (current.graph || current.roundId) {
    return current;
  }
  return (await getLatestCareRoundSnapshot()) ?? emptyCareLiveSnapshot();
}

export function subscribeCareLive(listener: Subscriber): () => void {
  const { subscribers } = hub();
  subscribers.add(listener);
  return () => {
    subscribers.delete(listener);
  };
}

function notify(snapshot: CareLiveSnapshot): void {
  for (const listener of hub().subscribers) {
    try {
      listener(snapshot);
    } catch {
      // A bad subscriber must not break the round.
    }
  }
}

export type PublishCareLiveInput = {
  roundId: string;
  status: CareRoundStatus;
  graph: CareLiveGraph;
  /** Set to false for ephemeral live ticks (e.g. 10s agent activity) to skip SQLite writes. */
  persist?: boolean;
};

/** Updates memory, persists graph on the round row, and fans out to SSE subscribers. Never throws. */
export async function publishCareLiveGraph(input: PublishCareLiveInput): Promise<CareLiveSnapshot> {
  const snapshot: CareLiveSnapshot = {
    roundId: input.roundId,
    status: input.status,
    graph: structuredClone(input.graph)
  };
  hub().current = snapshot;
  if (input.persist !== false) {
    try {
      await updateCareRoundGraph(input.roundId, input.graph);
    } catch {
      // Persistence failure must not abort the round; memory + SSE still move.
    }
  }
  notify(snapshot);
  return snapshot;
}

/** Clears memory after tests so suites do not leak snapshots. */
export function resetCareLiveHubForTests(): void {
  const state = hub();
  state.current = emptyCareLiveSnapshot();
  state.subscribers.clear();
}
