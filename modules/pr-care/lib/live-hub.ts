import type { CareLiveGraph, CareLiveSnapshot } from "@/modules/pr-care/lib/live-graph";
import { emptyCareLiveSnapshot } from "@/modules/pr-care/lib/live-graph";
import type { CareRoundStatus } from "@/modules/pr-care/lib/domain";
import { getLatestCareRoundSnapshot, updateCareRoundGraph } from "@/modules/pr-care/lib/repository";

type Subscriber = (snapshot: CareLiveSnapshot) => void;

let current: CareLiveSnapshot = emptyCareLiveSnapshot();
const subscribers = new Set<Subscriber>();

/** In-process snapshot used by SSE; falls back to DB when memory is empty. */
export function getCareLiveMemory(): CareLiveSnapshot {
  return current;
}

export async function getCareLiveSnapshot(): Promise<CareLiveSnapshot> {
  if (current.graph || current.roundId) {
    return current;
  }
  return (await getLatestCareRoundSnapshot()) ?? emptyCareLiveSnapshot();
}

export function subscribeCareLive(listener: Subscriber): () => void {
  subscribers.add(listener);
  return () => {
    subscribers.delete(listener);
  };
}

function notify(snapshot: CareLiveSnapshot): void {
  for (const listener of subscribers) {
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
};

/** Updates memory, persists graph on the round row, and fans out to SSE subscribers. Never throws. */
export async function publishCareLiveGraph(input: PublishCareLiveInput): Promise<CareLiveSnapshot> {
  const snapshot: CareLiveSnapshot = {
    roundId: input.roundId,
    status: input.status,
    graph: structuredClone(input.graph)
  };
  current = snapshot;
  try {
    await updateCareRoundGraph(input.roundId, input.graph);
  } catch {
    // Persistence failure must not abort the round; memory + SSE still move.
  }
  notify(snapshot);
  return snapshot;
}

/** Clears memory after tests so suites do not leak snapshots. */
export function resetCareLiveHubForTests(): void {
  current = emptyCareLiveSnapshot();
  subscribers.clear();
}
