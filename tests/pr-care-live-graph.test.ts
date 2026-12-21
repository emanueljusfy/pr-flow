import { afterEach, describe, expect, it } from "vitest";
import type { CarePr } from "@/modules/pr-care/lib/domain";
import {
  CARE_ORCHESTRATOR_ID,
  CARE_ORCHESTRATOR_PHASES,
  buildCareAgentGraph,
  careAgentAwaitingApproval,
  careAgentHasPendingDecision,
  careAgentHasPendingWait,
  careAgentNodeId,
  careRecentlyMergedForDash,
  emptyCareLiveGraph,
  markCareConflictResolved,
  refreshCareAgentGraph,
  setCareAgentStatus,
  setCareLivePhase
} from "@/modules/pr-care/lib/live-graph";
import type { CareState } from "@/modules/pr-care/lib/domain";
import { CARE_MERGED_DASH_MS } from "@/modules/pr-care/lib/domain";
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
    settled: [],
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
      ft: a.ft,
      pending: ["ci"],
      status: "queued"
    });
    expect(graph.agents[1]).toMatchObject({
      id: careAgentNodeId(b.key),
      repo: "justracker-bots",
      ft: b.ft,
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

  it("publishes decision ids, blocking flag, and wait flag by kind", () => {
    const mixed = asCarePr({
      repo: "jusfy-lawsuit-front",
      number: 256,
      pending: ["decision"],
      decisions: [
        { id: "D1", what: "Muda contrato", blocking: true },
        { id: "D2", what: "Sugestão opcional", blocking: false },
        { id: "D3", what: "Falta o Leo", wait: true }
      ]
    });
    const nonBlocking = asCarePr({
      repo: "jusfy-lawsuit",
      number: 10,
      pending: ["decision"],
      decisions: [{ id: "D1", what: "Sugestão", blocking: false }]
    });
    const without = asCarePr({ repo: "other", number: 1, pending: ["ci"], decisions: [] });
    const graph = buildCareAgentGraph(emptyCareLiveGraph("agents"), [[mixed], [nonBlocking], [without]]);
    const node = graph.agents.find((agent) => agent.prKey === mixed.key);
    const nonBlockingNode = graph.agents.find((agent) => agent.prKey === nonBlocking.key);

    expect(node?.decisionIds).toEqual(["D1", "D2"]);
    expect(node?.hasBlockingDecision).toBe(true);
    expect(node?.hasWait).toBe(true);
    expect(nonBlockingNode?.decisionIds).toEqual(["D1"]);
    expect(nonBlockingNode?.hasBlockingDecision).toBeUndefined();
    expect(graph.agents.find((agent) => agent.prKey === without.key)?.decisionIds).toBeUndefined();
    expect(graph.agents.find((agent) => agent.prKey === without.key)?.hasBlockingDecision).toBeUndefined();
    expect(graph.agents.find((agent) => agent.prKey === without.key)?.hasWait).toBeUndefined();
  });

  it("publishes reviewDecision on live agent nodes", () => {
    const awaiting = asCarePr({
      repo: "jusfy-backend",
      number: 1,
      pending: [],
      review: "REVIEW_REQUIRED",
      decisions: []
    });
    const approved = asCarePr({
      repo: "jusfy-backend",
      number: 2,
      pending: [],
      review: "APPROVED",
      ready: true,
      decisions: []
    });
    const graph = buildCareAgentGraph(emptyCareLiveGraph("agents"), [], [awaiting, approved]);

    expect(graph.agents.find((node) => node.prKey === awaiting.key)?.review).toBe("REVIEW_REQUIRED");
    expect(graph.agents.find((node) => node.prKey === approved.key)?.review).toBe("APPROVED");
  });
});

describe("care agent situation helpers", () => {
  it("marks pending decision from decisionIds", () => {
    expect(careAgentHasPendingDecision({ decisionIds: ["D1"] })).toBe(true);
    expect(careAgentHasPendingDecision({ decisionIds: [] })).toBe(false);
    expect(careAgentHasPendingDecision({})).toBe(false);
    expect(careAgentHasPendingWait({ hasWait: true })).toBe(true);
    expect(careAgentHasPendingWait({})).toBe(false);
  });

  it("marks awaiting approval when review is open and blockers are clear", () => {
    expect(
      careAgentAwaitingApproval({
        status: "watching",
        pending: [],
        review: "REVIEW_REQUIRED"
      })
    ).toBe(true);
    expect(
      careAgentAwaitingApproval({
        status: "succeeded",
        pending: ["hygiene"],
        review: "CHANGES_REQUESTED"
      })
    ).toBe(true);
    expect(
      careAgentAwaitingApproval({
        status: "watching",
        pending: ["ci"],
        review: "REVIEW_REQUIRED"
      })
    ).toBe(false);
    expect(
      careAgentAwaitingApproval({
        status: "ready",
        pending: [],
        review: "APPROVED"
      })
    ).toBe(false);
    expect(
      careAgentAwaitingApproval({
        status: "watching",
        pending: [],
        review: "APPROVED"
      })
    ).toBe(false);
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

describe("care live graph open PRs", () => {
  it("appends every open PR as ready or watching and skips duplicates already in a chain", () => {
    const work = asCarePr({ number: 1, pending: ["ci"], ready: false, ft: "FT-1" });
    const ready = asCarePr({
      number: 2,
      pending: ["notify_ready"],
      ready: true,
      ft: "FT-2",
      mergeable: "MERGEABLE",
      review: "APPROVED"
    });
    const watching = asCarePr({
      number: 258,
      repo: "jusfy-lawsuit-front",
      pending: [],
      ready: false,
      ft: "FT-6213",
      mergeable: "CONFLICTING"
    });
    const alsoReadyButInChain = asCarePr({
      number: 1,
      key: work.key,
      pending: ["ci"],
      ready: true,
      ft: "FT-1"
    });
    const graph = buildCareAgentGraph(
      emptyCareLiveGraph("agents"),
      [[work]],
      [ready, alsoReadyButInChain, watching]
    );

    expect(graph.agents).toHaveLength(3);
    expect(graph.agents[0]).toMatchObject({ prKey: work.key, status: "queued" });
    expect(graph.agents[1]).toMatchObject({
      prKey: ready.key,
      status: "ready",
      ft: "FT-2",
      pending: ["notify_ready"]
    });
    expect(graph.agents[2]).toMatchObject({
      prKey: watching.key,
      status: "watching",
      ft: "FT-6213",
      pending: ["conflict"]
    });
    expect(graph.edges.filter((edge) => edge.kind === "dispatch")).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ target: careAgentNodeId(work.key) }),
        expect.objectContaining({ target: careAgentNodeId(ready.key) }),
        expect.objectContaining({ target: careAgentNodeId(watching.key) })
      ])
    );
  });

  it("keeps recently merged PRs on the dash for five minutes", () => {
    const now = new Date("2026-12-15T16:00:00Z");
    const open = asCarePr({ number: 1, pending: [], ready: false, ft: "FT-1" });
    const merged = {
      key: "jusfy-lawsuit-front#258",
      repo: "jusfy-lawsuit-front",
      number: 258,
      ft: "FT-6213"
    };
    const graph = buildCareAgentGraph(emptyCareLiveGraph("agents"), [], [open], [merged]);

    expect(graph.agents).toHaveLength(2);
    expect(graph.agents.find((agent) => agent.prKey === merged.key)).toMatchObject({
      status: "merged",
      ft: "FT-6213",
      pending: []
    });
  });
});

describe("markCareConflictResolved", () => {
  it("drops conflict pending and clears CONFLICTING mergeable", () => {
    const pr = asCarePr({
      number: 1,
      pending: ["conflict", "comments"],
      mergeable: "CONFLICTING",
      ready: false
    });
    markCareConflictResolved(pr);
    expect(pr.pending).toEqual(["comments"]);
    expect(pr.mergeable).toBe("MERGEABLE");
  });
});

describe("refreshCareAgentGraph", () => {
  it("keeps succeeded/failed outcomes while refreshing open membership for done", () => {
    const work = asCarePr({ number: 1, pending: ["ci"], ready: false, ft: "FT-1" });
    const watching = asCarePr({ number: 2, pending: [], ready: false, ft: "FT-2" });
    let graph = buildCareAgentGraph(emptyCareLiveGraph("agents"), [[work]], [watching]);
    graph = setCareAgentStatus(graph, work.key, "succeeded", { summary: "ok" });

    const refreshed = refreshCareAgentGraph(graph, [[work]], [work, watching]);
    expect(refreshed.agents).toHaveLength(2);
    expect(refreshed.agents.find((agent) => agent.prKey === work.key)).toMatchObject({
      status: "succeeded",
      summary: "ok"
    });
    expect(refreshed.agents.find((agent) => agent.prKey === watching.key)?.status).toBe("watching");
  });

  it("does not bring conflict back after the agent resolved it", () => {
    const work = asCarePr({
      number: 1,
      pending: ["conflict"],
      mergeable: "CONFLICTING",
      ready: false,
      ft: "FT-1"
    });
    let graph = buildCareAgentGraph(emptyCareLiveGraph("agents"), [[work]]);
    expect(graph.agents[0]?.pending).toContain("conflict");

    markCareConflictResolved(work);
    graph = setCareAgentStatus(graph, work.key, "succeeded", {
      summary: "conflito resolvido",
      pending: graph.agents[0]!.pending.filter((item) => item !== "conflict")
    });

    const refreshed = refreshCareAgentGraph(graph, [[work]], [work]);
    const agent = refreshed.agents.find((node) => node.prKey === work.key);
    expect(agent).toMatchObject({
      status: "succeeded",
      summary: "conflito resolvido",
      pending: []
    });
    expect(agent?.pending).not.toContain("conflict");
  });
});

describe("careRecentlyMergedForDash", () => {
  it("includes just-closed keys and state entries still inside the grace window", () => {
    const now = new Date("2026-12-15T16:00:00Z");
    const state: CareState = {
      global: { epicFts: [], outsideFts: [], laneDay: null, channel: { marked: [], tracked: [], lastReadAt: 0 } },
      prs: {
        "repo#10": {
          threads: {},
          conversation: {},
          closed: true,
          closedAt: new Date(now.getTime() - CARE_MERGED_DASH_MS + 60_000).toISOString(),
          ft: "FT-10"
        },
        "repo#11": {
          threads: {},
          conversation: {},
          closed: true,
          closedAt: new Date(now.getTime() - CARE_MERGED_DASH_MS - 1).toISOString(),
          ft: "FT-11"
        },
        "repo#12": {
          threads: {},
          conversation: {},
          closed: true,
          closedAt: now.toISOString(),
          ft: "FT-12"
        }
      }
    };

    expect(careRecentlyMergedForDash(state, now, ["repo#99"])).toEqual(
      expect.arrayContaining([
        { key: "repo#10", repo: "repo", number: 10, ft: "FT-10" },
        { key: "repo#12", repo: "repo", number: 12, ft: "FT-12" },
        { key: "repo#99", repo: "repo", number: 99, ft: null }
      ])
    );
    expect(careRecentlyMergedForDash(state, now).map((item) => item.key)).not.toContain("repo#11");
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
