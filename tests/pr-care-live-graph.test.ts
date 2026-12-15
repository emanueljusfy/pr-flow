import { afterEach, describe, expect, it } from "vitest";
import type { CarePr } from "@/modules/pr-care/lib/domain";
import {
  CARE_ORCHESTRATOR_ID,
  CARE_ORCHESTRATOR_PHASES,
  buildCareAgentGraph,
  careAgentNodeId,
  emptyCareLiveGraph,
  setCareAgentStatus,
  setCareLivePhase
} from "@/modules/pr-care/lib/live-graph";
import { getCareLiveSnapshot, publishCareLiveGraph, resetCareLiveHubForTests } from "@/modules/pr-care/lib/live-hub";
import { insertCareRound } from "@/modules/pr-care/lib/repository";
import { withAiReviewTestDb } from "./pr-ai-review-test-db";
import { rawPr } from "./pr-care-fixtures";

function asCarePr(overrides: Partial<CarePr> & { pending?: CarePr["pending"] } = {}): CarePr {
  const base = rawPr(overrides);
  return {
    ...base,
    context: "gdc",
    decisions: [],
    decisionsSince: null,
    openComments: [],
    newConversation: [],
    commands: [],
    ready: false,
    pending: overrides.pending ?? ["conflict", "ci"],
    ...overrides
  };
}

describe("care live graph phase", () => {
  it("sets every orchestrator phase on the snapshot", () => {
    let graph = emptyCareLiveGraph("collect");
    for (const phase of CARE_ORCHESTRATOR_PHASES) {
      graph = setCareLivePhase(graph, phase);
      expect(graph.orchestrator.phase).toBe(phase);
      expect(graph.orchestrator.id).toBe(CARE_ORCHESTRATOR_ID);
    }
  });
});

describe("care live graph agent nodes", () => {
  it("builds one agent node per target with repo, pending and queued then running/succeeded/failed", () => {
    const a = asCarePr({ repo: "jusfy-lawsuit", number: 1, pending: ["ci"] });
    const b = asCarePr({ repo: "justracker-bots", number: 2, pending: ["comments"] });
    let graph = buildCareAgentGraph(emptyCareLiveGraph("agents"), [[a], [b]]);

    expect(graph.agents).toHaveLength(2);
    expect(graph.agents[0]).toMatchObject({
      id: careAgentNodeId(a.key),
      prKey: a.key,
      repo: "jusfy-lawsuit",
      pending: ["ci"],
      status: "queued"
    });
    expect(graph.agents[1]).toMatchObject({
      id: careAgentNodeId(b.key),
      repo: "justracker-bots",
      pending: ["comments"],
      status: "queued"
    });

    graph = setCareAgentStatus(graph, a.key, "running");
    expect(graph.agents.find((node) => node.prKey === a.key)?.status).toBe("running");
    graph = setCareAgentStatus(graph, a.key, "succeeded", { summary: "ok" });
    expect(graph.agents.find((node) => node.prKey === a.key)).toMatchObject({ status: "succeeded", summary: "ok" });
    graph = setCareAgentStatus(graph, b.key, "failed", { error: "timeout" });
    expect(graph.agents.find((node) => node.prKey === b.key)).toMatchObject({ status: "failed", error: "timeout" });
  });
});

describe("care live graph chain", () => {
  it("adds dispatch edges and a chain edge base→stacked", () => {
    const base = asCarePr({ number: 10, branch: "feat/base", base: "main", pending: ["ci"] });
    const stacked = asCarePr({ number: 11, branch: "feat/top", base: "feat/base", pending: ["conflict"] });
    const graph = buildCareAgentGraph(emptyCareLiveGraph("agents"), [[base, stacked]]);

    expect(graph.edges.filter((edge) => edge.kind === "dispatch")).toEqual([
      expect.objectContaining({ source: CARE_ORCHESTRATOR_ID, target: careAgentNodeId(base.key) }),
      expect.objectContaining({ source: CARE_ORCHESTRATOR_ID, target: careAgentNodeId(stacked.key) })
    ]);
    expect(graph.edges.filter((edge) => edge.kind === "chain")).toEqual([
      expect.objectContaining({
        source: careAgentNodeId(base.key),
        target: careAgentNodeId(stacked.key),
        kind: "chain"
      })
    ]);
  });
});

describe("care live hub publish", () => {
  afterEach(() => resetCareLiveHubForTests());

  it("persists phase on GET live after publish", async () => {
    await withAiReviewTestDb(async () => {
      const roundId = await insertCareRound("manual", new Date());
      for (const phase of CARE_ORCHESTRATOR_PHASES) {
        await publishCareLiveGraph({
          roundId,
          status: phase === "done" ? "succeeded" : phase === "failed" ? "failed" : "running",
          graph: setCareLivePhase(emptyCareLiveGraph(phase), phase)
        });
        const snapshot = await getCareLiveSnapshot();
        expect(snapshot.graph?.orchestrator.phase, phase).toBe(phase);
        expect(snapshot.roundId).toBe(roundId);
      }
    });
  });
});
