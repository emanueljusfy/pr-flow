import { describe, expect, it } from "vitest";
import { emptyCareLiveGraph } from "@/modules/pr-care/lib/live-graph";
import {
  advanceCarePhaseTiming,
  formatCareDurationMs,
  seedCareRoundPhaseTiming
} from "@/modules/pr-care/lib/phase-duration";
import { CARE_PHASE_NODE_KINDS } from "@/modules/pr-care/lib/to-flow-elements";

describe("formatCareDurationMs", () => {
  it("formats like rounds sheet", () => {
    expect(formatCareDurationMs(0)).toBe("0s");
    expect(formatCareDurationMs(12_000)).toBe("12s");
    expect(formatCareDurationMs(59_400)).toBe("59s");
    expect(formatCareDurationMs(60_000)).toBe("1 min 0s");
    expect(formatCareDurationMs(65_000)).toBe("1 min 5s");
    expect(formatCareDurationMs(125_500)).toBe("2 min 6s");
  });
});

describe("advanceCarePhaseTiming", () => {
  it("closes prior phase on advance", () => {
    const started = new Date("2026-12-16T12:00:00.000Z");
    const advanced = new Date("2026-12-16T12:00:12.000Z");
    const graph = {
      ...emptyCareLiveGraph("collect"),
      phaseStartedAt: started.toISOString(),
      phaseDurationsMs: {}
    };
    const next = advanceCarePhaseTiming(graph, "classify", advanced);
    expect(next.orchestrator.phase).toBe("classify");
    expect(next.phaseDurationsMs?.collect).toBe(12_000);
    expect(next.phaseStartedAt).toBe(advanced.toISOString());
  });

  it("preserves prior durations on new round", () => {
    const prior = {
      ...emptyCareLiveGraph("done"),
      phaseDurationsMs: {
        collect: 5_000,
        classify: 8_000,
        lanes: 3_000,
        agents: 120_000,
        hygiene: 2_000,
        channel: 4_000,
        dm: 6_000
      },
      phaseStartedAt: undefined
    };
    const now = new Date("2026-12-16T13:00:00.000Z");
    const seeded = seedCareRoundPhaseTiming(prior, now);
    expect(seeded.orchestrator.phase).toBe("collect");
    expect(seeded.phaseDurationsMs).toEqual(prior.phaseDurationsMs);
    expect(seeded.phaseStartedAt).toBe(now.toISOString());

    const afterCollect = advanceCarePhaseTiming(seeded, "classify", new Date("2026-12-16T13:00:07.000Z"));
    expect(afterCollect.phaseDurationsMs?.collect).toBe(7_000);
    expect(afterCollect.phaseDurationsMs?.classify).toBe(8_000);
    expect(afterCollect.phaseDurationsMs?.dm).toBe(6_000);
  });

  it("keeps phaseStartedAt on same-phase republish", () => {
    const started = new Date("2026-12-16T12:00:00.000Z");
    const later = new Date("2026-12-16T12:00:30.000Z");
    const graph = {
      ...emptyCareLiveGraph("agents"),
      phaseStartedAt: started.toISOString(),
      phaseDurationsMs: { collect: 1_000 }
    };
    const next = advanceCarePhaseTiming(graph, "agents", later);
    expect(next.phaseStartedAt).toBe(started.toISOString());
    expect(next.phaseDurationsMs?.collect).toBe(1_000);
    expect(next.phaseDurationsMs?.agents).toBeUndefined();
  });

  it("times visible kinds and optional agents", () => {
    const t0 = new Date("2026-12-16T12:00:00.000Z");
    let graph = seedCareRoundPhaseTiming(emptyCareLiveGraph("collect"), t0);
    const steps = [
      "classify",
      "lanes",
      "agents",
      "hygiene",
      "channel",
      "dm",
      "done"
    ] as const;
    for (let i = 0; i < steps.length; i += 1) {
      const at = new Date(t0.getTime() + (i + 1) * 10_000);
      graph = advanceCarePhaseTiming(graph, steps[i]!, at);
    }
    for (const kind of CARE_PHASE_NODE_KINDS) {
      expect(graph.phaseDurationsMs?.[kind]).toBe(10_000);
    }
    expect(graph.phaseDurationsMs?.agents).toBe(10_000);
    expect(graph.orchestrator.phase).toBe("done");
    expect(graph.phaseStartedAt).toBeUndefined();
  });
});
