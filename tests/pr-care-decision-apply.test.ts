import { afterEach, describe, expect, it, vi } from "vitest";
import {
  isCareAgentLockedForTests,
  resetCareAgentLocksForTests,
  tryAcquireCareAgentLock
} from "@/modules/pr-care/lib/agent-lock";
import {
  CARE_APPLYING_STALE_MS,
  type CareRawPr,
  type CareResult
} from "@/modules/pr-care/lib/domain";
import { startCareDecisionApply } from "@/modules/pr-care/lib/decision-apply";
import {
  claimableDecisionIds,
  clearStaleCareApplying,
  keepDecisionCommands,
  stripApplyingDecisionWork,
  writeCareApplyingClaim
} from "@/modules/pr-care/lib/applying";
import { computeCarePr } from "@/modules/pr-care/lib/pending";
import { applyCareRound } from "@/modules/pr-care/lib/record";
import {
  getCareLiveMemory,
  publishCareLiveGraph,
  resetCareLiveHubForTests
} from "@/modules/pr-care/lib/live-hub";
import { emptyCareLiveGraph } from "@/modules/pr-care/lib/live-graph";
import { ptBR } from "@/modules/messages/pt-BR";
import {
  insertCareRound,
  listCareRounds,
  loadCareState,
  saveCareState
} from "@/modules/pr-care/lib/repository";
import {
  resetCareRoundLockForTests,
  startCareRound,
  type CareRoundDeps
} from "@/modules/pr-care/lib/round-service";
import { withAiReviewTestDb } from "./pr-ai-review-test-db";
import { AUTHOR, NOW, careState, rawPr } from "./pr-care-fixtures";

vi.mock("@/modules/observability/lib/system-logger", () => ({ writeSystemLogFireAndForget: vi.fn() }));

const decision = {
  id: "D1",
  what: "Eventos Segment",
  link: "https://github.com/x#issuecomment-1",
  proposal: "Sugiro (b)"
};
const decision3 = {
  id: "D3",
  what: "Outro",
  link: "https://github.com/x#issuecomment-3",
  proposal: "Sugiro (a)"
};
const decision4 = {
  id: "D4",
  what: "Quarto",
  link: "https://github.com/x#issuecomment-4",
  proposal: "Sugiro (c)"
};

const comment = (id: number, text: string) => ({
  id: `conversa:${id}`,
  author: AUTHOR,
  text,
  version: "2026-12-15T13:26:24Z",
  url: `https://github.com/jusfy/jusfy-lawsuit-front/pull/256#issuecomment-${id}`
});

function stateWithDecisions(
  items = [decision, decision3, decision4],
  extra: Record<string, unknown> = {}
) {
  return careState({
    "jusfy-lawsuit-front#256": {
      threads: {},
      conversation: {},
      laneSeen: "FT-6161|false",
      decisions: {
        items,
        since: "2026-12-15T12:30:25Z",
        remindedOn: "2026-12-15",
        lastId: items.length
      },
      ...extra
    }
  });
}

function rawWithAccept(...ids: string[]): CareRawPr {
  return rawPr({
    conversation: [comment(9, `aceito ${ids.join(" ")}`)]
  });
}

afterEach(() => {
  resetCareAgentLocksForTests();
  resetCareLiveHubForTests();
  resetCareRoundLockForTests();
});

describe("PR care decision apply", () => {
  it("collects and runs agent for one PR only", async () => {
    await withAiReviewTestDb(async () => {
      await saveCareState(stateWithDecisions());
      const collectCalls: string[] = [];
      const agentKeys: string[] = [];
      const started = await startCareDecisionApply(
        { repo: "jusfy-lawsuit-front", pr: 256, ids: ["D1"] },
        {
          now: () => NOW,
          getLogin: async () => AUTHOR,
          collectOne: async (repo, number) => {
            collectCalls.push(`${repo}#${number}`);
            return rawWithAccept("D1");
          },
          runAgent: async ({ pr }) => {
            agentKeys.push(pr.key);
            return {
              ok: true,
              result: {
                key: pr.key,
                threads: { "conversa:9": "resolvida" },
                commits: [],
                pushed: false,
                needsYou: [],
                waiting: "",
                summary: "D1 aplicado"
              }
            };
          },
          listCards: async () => [],
          publishLive: async (input) => {
            resetCareLiveHubForTests();
            return publishCareLiveGraph(input);
          }
        }
      );
      expect(started.status).toBe("started");
      if (started.status === "started") {
        await started.done;
      }
      expect(collectCalls).toEqual(["jusfy-lawsuit-front#256"]);
      expect(agentKeys).toEqual(["jusfy-lawsuit-front#256"]);
    });
  });

  it("skips classify lanes channel and dm", async () => {
    await withAiReviewTestDb(async () => {
      await saveCareState(stateWithDecisions());
      const jira = await import("@/modules/pr-care/lib/jira");
      const channel = await import("@/modules/pr-care/lib/channel");
      const slack = await import("@/modules/slack/lib/slack-private-message-service");
      const round = await import("@/modules/pr-care/lib/round-service");
      const collect = await import("@/modules/pr-care/lib/collect");
      const classify = vi.spyOn(jira, "classifyCareFts");
      const moveCard = vi.spyOn(jira, "moveCareJiraCard");
      const runChannel = vi.spyOn(channel, "runCareChannel");
      const sendDm = vi.spyOn(slack, "sendPrivateSlackMessage");
      const startRound = vi.spyOn(round, "startCareRound");
      const collectAll = vi.spyOn(collect, "collectCarePrs");
      try {
        const started = await startCareDecisionApply(
          { repo: "jusfy-lawsuit-front", pr: 256, ids: ["D1"] },
          {
            now: () => NOW,
            getLogin: async () => AUTHOR,
            collectOne: async () => rawWithAccept("D1"),
            runAgent: async ({ pr }) => ({
              ok: true,
              result: {
                key: pr.key,
                threads: { "conversa:9": "resolvida" },
                commits: [],
                pushed: false,
                needsYou: [],
                waiting: "",
                summary: "ok"
              }
            }),
            listCards: async () => []
          }
        );
        if (started.status === "started") {
          await started.done;
        }
        expect(classify).not.toHaveBeenCalled();
        expect(moveCard).not.toHaveBeenCalled();
        expect(runChannel).not.toHaveBeenCalled();
        expect(sendDm).not.toHaveBeenCalled();
        expect(startRound).not.toHaveBeenCalled();
        expect(collectAll).not.toHaveBeenCalled();
      } finally {
        classify.mockRestore();
        moveCard.mockRestore();
        runChannel.mockRestore();
        sendDm.mockRestore();
        startRound.mockRestore();
        collectAll.mockRestore();
      }
    });
  });

  it("patches agent card to running without phase fan", async () => {
    await withAiReviewTestDb(async () => {
      await saveCareState(stateWithDecisions());
      await publishCareLiveGraph({
        roundId: "prev",
        status: "succeeded",
        graph: {
          ...emptyCareLiveGraph("dm"),
          agents: [
            {
              id: "agent:jusfy-lawsuit-front#256",
              prKey: "jusfy-lawsuit-front#256",
              repo: "jusfy-lawsuit-front",
              number: 256,
              ft: "FT-6161",
              pending: ["decision"],
              status: "watching"
            }
          ]
        }
      });
      const phases: string[] = [];
      let sawRunning = false;
      const started = await startCareDecisionApply(
        { repo: "jusfy-lawsuit-front", pr: 256, ids: ["D1"] },
        {
          now: () => NOW,
          getLogin: async () => AUTHOR,
          collectOne: async () => {
            const snap = getCareLiveMemory();
            phases.push(snap.graph?.orchestrator.phase ?? "");
            const agent = snap.graph?.agents.find((a) => a.prKey === "jusfy-lawsuit-front#256");
            if (agent?.status === "running") {
              sawRunning = true;
            }
            return rawWithAccept("D1");
          },
          runAgent: async ({ pr }) => ({
            ok: true,
            result: {
              key: pr.key,
              threads: {},
              commits: [],
              pushed: false,
              needsYou: [{ id: "D1", what: "still", link: decision.link, proposal: "x" }],
              waiting: "",
              summary: "ok"
            }
          }),
          listCards: async () => []
        }
      );
      if (started.status === "started") {
        await started.done;
      }
      expect(sawRunning).toBe(true);
      expect(phases.every((phase) => phase === "dm")).toBe(true);
    });
  });

  it("claims applying ids and skips overlap", async () => {
    await withAiReviewTestDb(async () => {
      await saveCareState(stateWithDecisions());
      let agents = 0;
      const first = await startCareDecisionApply(
        { repo: "jusfy-lawsuit-front", pr: 256, ids: ["D1", "D3"] },
        {
          now: () => NOW,
          getLogin: async () => AUTHOR,
          collectOne: async () => {
            // Hold the lock while we try the overlapping claim.
            await new Promise((r) => setTimeout(r, 30));
            return rawWithAccept("D1", "D3");
          },
          runAgent: async ({ pr }) => {
            agents += 1;
            return {
              ok: true,
              result: {
                key: pr.key,
                threads: {},
                commits: [],
                pushed: false,
                needsYou: [
                  { id: "D1", what: decision.what, link: decision.link, proposal: decision.proposal },
                  { id: "D3", what: decision3.what, link: decision3.link, proposal: decision3.proposal }
                ],
                waiting: "",
                summary: "running"
              }
            };
          },
          listCards: async () => []
        }
      );
      expect(first.status).toBe("started");

      const overlap = await startCareDecisionApply(
        { repo: "jusfy-lawsuit-front", pr: 256, ids: ["D1"] },
        { now: () => NOW, getLogin: async () => AUTHOR, collectOne: async () => rawWithAccept("D1") }
      );
      expect(overlap.status).toBe("skipped");

      if (first.status === "started") {
        await first.done;
      }

      const afterFirst = await loadCareState();
      // First run left items open; applying cleared after agent. Re-claim D4 only.
      await saveCareState(
        writeCareApplyingClaim(afterFirst, "jusfy-lawsuit-front#256", ["D1", "D3"], "decision", NOW)
      );

      let ranIds: string[] = [];
      const onlyD4 = await startCareDecisionApply(
        { repo: "jusfy-lawsuit-front", pr: 256, ids: ["D1", "D4"] },
        {
          now: () => NOW,
          getLogin: async () => AUTHOR,
          collectOne: async () => rawWithAccept("D1", "D4"),
          runAgent: async ({ pr }) => {
            ranIds = pr.commands.map((c) => c.id);
            return {
              ok: true,
              result: {
                key: pr.key,
                threads: {},
                commits: [],
                pushed: false,
                needsYou: [],
                waiting: "",
                summary: "D4"
              }
            };
          },
          listCards: async () => []
        }
      );
      expect(onlyD4.status).toBe("started");
      if (onlyD4.status === "started") {
        await onlyD4.done;
      }
      expect(ranIds).toEqual(["D4"]);
      expect(agents).toBe(1);
    });
  });

  it("full round skips decision commands already applying", async () => {
    await withAiReviewTestDb(async () => {
      const base = stateWithDecisions();
      const claimed = writeCareApplyingClaim(base, "jusfy-lawsuit-front#256", ["D1"], "decision", NOW);
      await saveCareState(claimed);
      const agents: string[] = [];
      const deps: CareRoundDeps = {
        now: () => NOW,
        getLogin: async () => AUTHOR,
        careSlugs: async () => undefined,
        collect: async () => [rawWithAccept("D1")],
        jiraConfigured: () => false,
        slackConfigured: () => false,
        runAgent: async ({ pr }) => {
          agents.push(pr.key);
          return {
            ok: true,
            result: {
              key: pr.key,
              threads: {},
              commits: [],
              pushed: false,
              needsYou: [],
              waiting: "",
              summary: "should not run"
            }
          };
        },
        readLegacy: async () => null
      };
      const started = await startCareRound("manual", deps);
      expect(started.status).toBe("started");
      if (started.status === "started") {
        await started.done;
      }
      expect(agents).toEqual([]);
    });
  });

  it("settle clears applying and keeps settled", async () => {
    const pr = computeCarePr(rawWithAccept("D1"), stateWithDecisions(), AUTHOR, NOW);
    const scoped = keepDecisionCommands(pr, ["D1"]);
    const withApplying = writeCareApplyingClaim(
      stateWithDecisions(),
      "jusfy-lawsuit-front#256",
      ["D1"],
      "decision",
      NOW
    );
    const result: CareResult = {
      key: scoped.key,
      threads: { "conversa:9": "resolvida" },
      commits: [{ url: "https://c/1", description: "fix" }],
      pushed: true,
      needsYou: [],
      waiting: "",
      summary: "D1 ok"
    };
    const after = applyCareRound({
      state: withApplying,
      collection: { prs: [scoped], attention: [scoped.key], closed: [], laneDaily: false },
      results: new Map([[scoped.key, result]]),
      lanesChecked: false,
      now: NOW
    });
    const seen = after.prs["jusfy-lawsuit-front#256"];
    expect(seen.applying).toBeUndefined();
    expect(seen.settled?.some((item) => item.id === "D1")).toBe(true);
    expect(seen.decisions).toBeUndefined();
  });

  it("clears applying on fail and on stale reclaim", async () => {
    await withAiReviewTestDb(async () => {
      await saveCareState(stateWithDecisions());
      const failed = await startCareDecisionApply(
        { repo: "jusfy-lawsuit-front", pr: 256, ids: ["D1"] },
        {
          now: () => NOW,
          getLogin: async () => AUTHOR,
          collectOne: async () => rawWithAccept("D1"),
          runAgent: async () => ({ ok: false, error: "boom" }),
          listCards: async () => []
        }
      );
      if (failed.status === "started") {
        await failed.done;
      }
      const afterFail = await loadCareState();
      expect(afterFail.prs["jusfy-lawsuit-front#256"]?.applying).toBeUndefined();

      const staleAt = new Date(NOW.getTime() - CARE_APPLYING_STALE_MS - 1);
      const stale = writeCareApplyingClaim(
        stateWithDecisions(),
        "jusfy-lawsuit-front#256",
        ["D3"],
        "decision",
        staleAt
      );
      clearStaleCareApplying(stale.prs["jusfy-lawsuit-front#256"], NOW);
      expect(stale.prs["jusfy-lawsuit-front#256"].applying).toBeUndefined();
      expect(claimableDecisionIds(["D3"], stale.prs["jusfy-lawsuit-front#256"], NOW)).toEqual(["D3"]);
    });
  });

  it("no-ops when all ids settled or applying", async () => {
    await withAiReviewTestDb(async () => {
      const settled = stateWithDecisions([decision], {
        settled: [
          {
            id: "D1",
            action: "accept" as const,
            what: decision.what,
            link: decision.link,
            commentUrl: "u",
            at: "2026-12-15T13:00:00Z"
          }
        ]
      });
      await saveCareState(settled);
      const a = await startCareDecisionApply(
        { repo: "jusfy-lawsuit-front", pr: 256, ids: ["D1"] },
        { now: () => NOW, getLogin: async () => AUTHOR, collectOne: async () => rawWithAccept("D1") }
      );
      expect(a).toEqual({ status: "skipped", reason: "nothing_to_claim" });

      const applying = writeCareApplyingClaim(stateWithDecisions(), "jusfy-lawsuit-front#256", ["D1"], "decision", NOW);
      await saveCareState(applying);
      const b = await startCareDecisionApply(
        { repo: "jusfy-lawsuit-front", pr: 256, ids: ["D1"] },
        { now: () => NOW, getLogin: async () => AUTHOR, collectOne: async () => rawWithAccept("D1") }
      );
      expect(b).toEqual({ status: "skipped", reason: "nothing_to_claim" });
    });
  });

  it("per-PR mutex blocks second runCareAgent", async () => {
    await withAiReviewTestDb(async () => {
      await saveCareState(stateWithDecisions());
      const release = tryAcquireCareAgentLock("jusfy-lawsuit-front#256");
      expect(release).not.toBeNull();
      expect(isCareAgentLockedForTests("jusfy-lawsuit-front#256")).toBe(true);

      const skipped = await startCareDecisionApply(
        { repo: "jusfy-lawsuit-front", pr: 256, ids: ["D1"] },
        { now: () => NOW, getLogin: async () => AUTHOR, collectOne: async () => rawWithAccept("D1") }
      );
      expect(skipped).toEqual({ status: "skipped", reason: "mutex_held" });

      const agents: string[] = [];
      const deps: CareRoundDeps = {
        now: () => NOW,
        getLogin: async () => AUTHOR,
        careSlugs: async () => undefined,
        collect: async () => [rawWithAccept("D1")],
        jiraConfigured: () => false,
        slackConfigured: () => false,
        runAgent: async ({ pr }) => {
          agents.push(pr.key);
          return {
            ok: true,
            result: {
              key: pr.key,
              threads: {},
              commits: [],
              pushed: false,
              needsYou: [],
              waiting: "",
              summary: "nope"
            }
          };
        },
        readLegacy: async () => null
      };
      const round = await startCareRound("manual", deps);
      if (round.status === "started") {
        await round.done;
      }
      expect(agents).toEqual([]);
      release?.();
    });
  });

  it("round skips decision-only applying but keeps conflict ci", async () => {
    const base = stateWithDecisions();
    const claimed = writeCareApplyingClaim(base, "jusfy-lawsuit-front#256", ["D1"], "decision", NOW);
    const decisionOnly = computeCarePr(rawWithAccept("D1"), claimed, AUTHOR, NOW);
    const strippedDecision = stripApplyingDecisionWork(decisionOnly, claimed.prs["jusfy-lawsuit-front#256"], NOW);
    expect(strippedDecision.commands).toEqual([]);
    expect(strippedDecision.pending.includes("decision")).toBe(false);

    const withConflict = computeCarePr(
      rawPr({
        mergeable: "CONFLICTING",
        conversation: [comment(9, "aceito D1")]
      }),
      claimed,
      AUTHOR,
      NOW
    );
    const strippedConflict = stripApplyingDecisionWork(withConflict, claimed.prs["jusfy-lawsuit-front#256"], NOW);
    expect(strippedConflict.pending).toContain("conflict");
    expect(strippedConflict.commands).toEqual([]);

    const withCi = computeCarePr(
      rawPr({
        checks: { ok: 0, failed: 1, pending: 0, failures: ["lint"] },
        conversation: [comment(9, "aceito D1")]
      }),
      claimed,
      AUTHOR,
      NOW
    );
    const strippedCi = stripApplyingDecisionWork(withCi, claimed.prs["jusfy-lawsuit-front#256"], NOW);
    expect(strippedCi.pending).toContain("ci");
  });

  it("migrates missing applying and persists claim shape", async () => {
    await withAiReviewTestDb(async () => {
      await saveCareState(stateWithDecisions());
      const loaded = await loadCareState();
      expect(loaded.prs["jusfy-lawsuit-front#256"].applying).toBeUndefined();

      const claimed = writeCareApplyingClaim(loaded, "jusfy-lawsuit-front#256", ["D1"], "decision", NOW);
      expect(claimed.prs["jusfy-lawsuit-front#256"].applying).toEqual({
        ids: ["D1"],
        startedAt: NOW.toISOString(),
        source: "decision"
      });
      await saveCareState(claimed);
      const again = await loadCareState();
      expect(again.prs["jusfy-lawsuit-front#256"].applying).toEqual({
        ids: ["D1"],
        startedAt: NOW.toISOString(),
        source: "decision"
      });

      const roundOnly = writeCareApplyingClaim(
        stateWithDecisions(),
        "jusfy-lawsuit-front#256",
        ["D3"],
        "round",
        NOW
      );
      expect(roundOnly.prs["jusfy-lawsuit-front#256"].applying).toEqual({
        ids: ["D3"],
        startedAt: NOW.toISOString(),
        source: "round"
      });
    });
  });

  it("records decision trigger round and label", async () => {
    await withAiReviewTestDb(async () => {
      await saveCareState(stateWithDecisions());
      const started = await startCareDecisionApply(
        { repo: "jusfy-lawsuit-front", pr: 256, ids: ["D1"] },
        {
          now: () => NOW,
          getLogin: async () => AUTHOR,
          collectOne: async () => rawWithAccept("D1"),
          runAgent: async ({ pr }) => ({
            ok: true,
            result: {
              key: pr.key,
              threads: {},
              commits: [],
              pushed: false,
              needsYou: [],
              waiting: "",
              summary: "ok"
            }
          }),
          listCards: async () => []
        }
      );
      expect(started.status).toBe("started");
      if (started.status === "started") {
        await started.done;
        const rounds = await listCareRounds(5);
        const row = rounds.find((r) => r.id === started.roundId);
        expect(row?.trigger).toBe("decision");
        expect(ptBR.prCare.trigger.decision).toBe("decisão");
        expect(ptBR.prCare.trigger[row!.trigger]).toBe("decisão");
      }
      // Also ensure insertCareRound accepts the literal.
      const id = await insertCareRound("decision", NOW);
      expect(id).toEqual(expect.any(String));
    });
  });

  it("records a feedback apply as a feedback round", async () => {
    await withAiReviewTestDb(async () => {
      await saveCareState(
        careState({
          "jusfy-lawsuit-front#256": {
            threads: {},
            conversation: {},
            decisions: {
              items: [
                {
                  id: "D1",
                  what: "Rodar ANALYZE antes de subir a PR",
                  manual: true,
                  feedback: { text: "ANALYZE concluído", source: "owner", at: "2026-12-15T13:00:00.000Z" }
                }
              ],
              since: null,
              remindedOn: null,
              lastId: 1
            }
          }
        })
      );
      const started = await startCareDecisionApply(
        { repo: "jusfy-lawsuit-front", pr: 256, ids: ["D1"], trigger: "feedback" },
        {
          now: () => NOW,
          getLogin: async () => AUTHOR,
          collectOne: async () => rawPr(),
          runAgent: async ({ pr }) => ({
            ok: true,
            result: { key: pr.key, threads: {}, commits: [], pushed: false, needsYou: [], waiting: "", summary: "ok" }
          }),
          listCards: async () => []
        }
      );
      expect(started.status).toBe("started");
      if (started.status === "started") {
        await started.done;
        const rounds = await listCareRounds(5);
        expect(rounds.find((r) => r.id === started.roundId)?.trigger).toBe("feedback");
        expect(ptBR.prCare.trigger[rounds.find((r) => r.id === started.roundId)!.trigger]).toBe("retorno");
      }
    });
  });
});
