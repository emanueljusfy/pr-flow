import type { CareLiveGraph, CareOrchestratorPhase } from "@/modules/pr-care/lib/live-graph";

/** Same shape as the rounds sheet duration helper (`Ns` / `M min Ss`). */
export function formatCareDurationMs(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  return seconds >= 60 ? `${Math.floor(seconds / 60)} min ${seconds % 60}s` : `${seconds}s`;
}

const TERMINAL: ReadonlySet<CareOrchestratorPhase> = new Set(["done", "failed"]);

function isTimedPhase(phase: CareOrchestratorPhase): boolean {
  return !TERMINAL.has(phase);
}

/**
 * Closes the previous phase wall-clock into `phaseDurationsMs` when advancing,
 * and sets `phaseStartedAt` for the next timed phase.
 */
export function advanceCarePhaseTiming(
  graph: CareLiveGraph,
  nextPhase: CareOrchestratorPhase,
  now: Date = new Date()
): CareLiveGraph {
  const prev = graph.orchestrator.phase;
  const durations: Partial<Record<CareOrchestratorPhase, number>> = {
    ...(graph.phaseDurationsMs ?? {})
  };

  if (prev === nextPhase) {
    return {
      ...graph,
      orchestrator: { ...graph.orchestrator, phase: nextPhase },
      phaseDurationsMs: durations,
      // Same-phase republish (e.g. agents status ticks) must not reset the clock.
      phaseStartedAt:
        graph.phaseStartedAt ?? (isTimedPhase(nextPhase) ? now.toISOString() : undefined)
    };
  }

  if (isTimedPhase(prev) && graph.phaseStartedAt) {
    const started = new Date(graph.phaseStartedAt).getTime();
    if (!Number.isNaN(started)) {
      durations[prev] = Math.max(0, now.getTime() - started);
    }
  }

  return {
    ...graph,
    orchestrator: { ...graph.orchestrator, phase: nextPhase },
    phaseDurationsMs: durations,
    phaseStartedAt: isTimedPhase(nextPhase) ? now.toISOString() : undefined
  };
}

/** New round: keep last closed durations, reset phase clock for `collect`. */
export function seedCareRoundPhaseTiming(graph: CareLiveGraph, now: Date = new Date()): CareLiveGraph {
  return {
    ...graph,
    orchestrator: { ...graph.orchestrator, phase: "collect" },
    phaseDurationsMs: { ...(graph.phaseDurationsMs ?? {}) },
    phaseStartedAt: now.toISOString()
  };
}
