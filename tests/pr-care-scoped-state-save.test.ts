import { afterEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { resetCareAgentLocksForTests, tryAcquireCareAgentLock } from "@/modules/pr-care/lib/agent-lock";
import type { CarePrState, CareResult } from "@/modules/pr-care/lib/domain";
import { startCareDecisionApply } from "@/modules/pr-care/lib/decision-apply";
import { resetCareLiveHubForTests } from "@/modules/pr-care/lib/live-hub";
import { loadCareState, listCareRounds, saveCareState, updateCareConfig } from "@/modules/pr-care/lib/repository";
import { resetCareRoundLockForTests, startCareRound, type CareRoundDeps } from "@/modules/pr-care/lib/round-service";
import { prCareConfig, prCarePrs } from "@/modules/pr-care/lib/schema";
import { getDb } from "@/modules/db/lib/db";
import { withAiReviewTestDb } from "./pr-ai-review-test-db";
import { AUTHOR, NOW, careState, rawPr } from "./pr-care-fixtures";

const DAY = "2026-12-15";
const LANE = "FT-6161|false";
const KEY_117 = "customer-management-service#117";
const KEY_256 = "jusfy-lawsuit-front#256";
const KEY_300 = "jusfy-lawsuit-front#300";
const KEY_1 = "jusfy-lawsuit-front#1";
const APPLY_AT = "2026-12-15T13:38:42Z";
const SAME_SECOND = "2026-12-15T13:30:00.500Z";
const SAME_SECOND_AT = "2026-12-15T13:30:00Z";
const DECISION_CLAIM = {
  ids: ["D10"],
  source: "decision" as const,
  startedAt: "2026-12-15T13:38:42.000Z"
};

function openDecisions(items: Array<{ id: string; what: string }>) {
  return { items, since: "2026-12-15T12:30:25Z", remindedOn: DAY, lastId: 10 };
}

function quiet(extra: Partial<CarePrState> = {}): CarePrState {
  return { threads: {}, conversation: {}, laneSeen: LANE, hygieneSha: "sha1", readySha: "sha1", ...extra };
}

function comment(id: number, text: string, repo = "jusfy-lawsuit-front", number = 256) {
  return {
    id: `conversa:${id}`,
    author: AUTHOR,
    text,
    version: "2026-12-15T13:26:24Z",
    url: `https://github.com/jusfy/${repo}/pull/${number}#issuecomment-${id}`
  };
}

async function settleD10(applyNow: string): Promise<void> {
  const started = await startCareDecisionApply(
    { repo: "customer-management-service", pr: 117, ids: ["D10"] },
    {
      now: () => new Date(applyNow),
      getLogin: async () => AUTHOR,
      collectOne: async () =>
        rawPr({
          repo: "customer-management-service",
          number: 117,
          conversation: [comment(10, "recuso D10", "customer-management-service", 117)]
        }),
      runAgent: async ({ pr }) => agentOk(pr.key, "recusado", [])
    }
  );
  if (started.status !== "started") {
    throw new Error(`apply did not start: ${started.reason}`);
  }
  await started.done;
}

function agentOk(key: string, summary: string, needsYou: CareResult["needsYou"] = []): { ok: true; result: CareResult } {
  return { ok: true, result: { key, threads: {}, commits: [], pushed: false, waiting: "", needsYou, summary } };
}

function harness(overrides: Partial<CareRoundDeps> = {}) {
  const agents: string[] = [];
  const deps: CareRoundDeps = {
    now: () => NOW,
    getLogin: async () => AUTHOR,
    collect: async () => [],
    careSlugs: async () => undefined,
    jiraConfigured: () => true,
    classify: async () => new Map(),
    readCards: async () => [],
    moveCard: async () => undefined,
    orphanEvidence: async () => new Map(),
    readCard: async () => null,
    runAgent: async ({ pr }) => {
      agents.push(pr.key);
      return agentOk(pr.key, "ok");
    },
    hygiene: async () => [],
    slackConfigured: () => false,
    channelDue: async () => false,
    runChannel: async (state) => ({ state, outcome: { marked: [], partial: [] } }),
    sendDm: async () => ({ ok: true, channel: "D1", ts: "ts", permalink: null, skipped: false }),
    readLegacy: async () => null,
    baseUrl: "http://app",
    ...overrides
  };
  return { deps, agents };
}

async function runRound(deps: CareRoundDeps) {
  const started = await startCareRound("manual", deps);
  if (started.status !== "started") {
    throw new Error("round did not start");
  }
  const outcome = await started.done;
  if (!outcome) {
    const rounds = await listCareRounds();
    throw new Error(rounds[0]?.log || "round failed");
  }
  return outcome;
}

async function prUpdatedAt(key: string): Promise<number> {
  const rows = await getDb().select({ updatedAt: prCarePrs.updatedAt }).from(prCarePrs).where(eq(prCarePrs.key, key)).limit(1);
  if (!rows[0]) {
    throw new Error(`missing pr row ${key}`);
  }
  return rows[0].updatedAt.getTime();
}

async function configUpdatedAt(): Promise<number> {
  const rows = await getDb()
    .select({ updatedAt: prCareConfig.updatedAt })
    .from(prCareConfig)
    .where(eq(prCareConfig.id, "default"))
    .limit(1);
  if (!rows[0]) {
    throw new Error("missing care config");
  }
  return rows[0].updatedAt.getTime();
}

async function patchPr(key: string, patch: Partial<CarePrState>): Promise<number> {
  const rows = await getDb().select().from(prCarePrs).where(eq(prCarePrs.key, key)).limit(1);
  if (!rows[0]) {
    throw new Error(`missing pr row ${key}`);
  }
  const current = JSON.parse(rows[0].state) as CarePrState;
  const next: CarePrState = { ...current, ...patch };
  for (const [field, value] of Object.entries(patch)) {
    if (value === undefined) {
      delete next[field as keyof CarePrState];
    }
  }
  await getDb().update(prCarePrs).set({ state: JSON.stringify(next), updatedAt: new Date() }).where(eq(prCarePrs.key, key));
  return prUpdatedAt(key);
}

async function replacePr(key: string, pr: CarePrState): Promise<number> {
  await getDb().update(prCarePrs).set({ state: JSON.stringify(pr), updatedAt: new Date() }).where(eq(prCarePrs.key, key));
  return prUpdatedAt(key);
}

async function writeEpicFts(epicFts: string[]): Promise<void> {
  const rows = await getDb().select().from(prCareConfig).where(eq(prCareConfig.id, "default")).limit(1);
  if (!rows[0]) {
    throw new Error("missing care config");
  }
  const global = JSON.parse(rows[0].globalState) as { epicFts?: string[] };
  global.epicFts = epicFts;
  await getDb()
    .update(prCareConfig)
    .set({ globalState: JSON.stringify(global), updatedAt: new Date() })
    .where(eq(prCareConfig.id, "default"));
}

/** Legacy import and the round clock both touch config; stamp import first so a later global write is visible. */
async function finishLegacyImport(): Promise<void> {
  await updateCareConfig({ legacyImportedAt: NOW });
}

/** The round and the apply swallow some dependency errors. Hold the assertion and rethrow after they return. */
function held() {
  let failure: unknown;
  return {
    async run(body: () => Promise<void> | void) {
      try {
        await body();
      } catch (error) {
        failure ??= error;
      }
    },
    assert() {
      if (failure) {
        throw failure;
      }
    }
  };
}

describe("PR care scoped state save", () => {
  afterEach(() => {
    resetCareRoundLockForTests();
    resetCareAgentLocksForTests();
    resetCareLiveHubForTests();
  });

  it("mutex skip keeps settled D10", async () => {
    await withAiReviewTestDb(async () => {
      await saveCareState(
        careState(
          {
            [KEY_117]: quiet({
              decisions: openDecisions([{ id: "D10", what: "Contrato" }])
            })
          },
          { epicFts: ["FT-6161"], laneDay: DAY }
        )
      );
      const release = tryAcquireCareAgentLock(KEY_117);
      if (!release) {
        throw new Error("lock was already held");
      }
      let stamp = 0;
      const { deps, agents } = harness({
        collect: async () => {
          stamp = await replacePr(KEY_117, {
            threads: {},
            conversation: {},
            settled: [
              {
                id: "D10",
                action: "reject",
                what: "Contrato",
                commentUrl: "https://github.com/jusfy/customer-management-service/pull/117#issuecomment-10",
                at: APPLY_AT
              }
            ]
          });
          return [
            rawPr({
              repo: "customer-management-service",
              number: 117,
              mergeable: "CONFLICTING"
            })
          ];
        }
      });
      try {
        await runRound(deps);
      } finally {
        release();
      }

      const state = await loadCareState();
      const row = state.prs[KEY_117];
      expect(row.settled).toEqual(expect.arrayContaining([expect.objectContaining({ id: "D10", action: "reject" })]));
      expect(row.decisions?.items.map((item) => item.id) ?? []).not.toContain("D10");
      expect(await prUpdatedAt(KEY_117)).toBe(stamp);
      expect(agents).not.toContain(KEY_117);
      expect((await listCareRounds())[0].log).toContain(`${KEY_117}: agente já em andamento (mutex); pulo nesta rodada`);
    });
  });

  it("no pending leaves the PR row unchanged", async () => {
    await withAiReviewTestDb(async () => {
      await saveCareState(
        careState(
          { [KEY_256]: quiet() },
          { epicFts: ["FT-6161"], laneDay: DAY }
        )
      );
      let stamp = 0;
      const { deps } = harness({
        collect: async () => {
          stamp = await patchPr(KEY_256, { last: "from-other-writer" });
          return [rawPr({ review: "APPROVED" })];
        }
      });

      await runRound(deps);

      const state = await loadCareState();
      expect(state.prs[KEY_256].last).toBe("from-other-writer");
      expect(await prUpdatedAt(KEY_256)).toBe(stamp);
    });
  });

  it("final save keeps concurrent readySha and notify_ready", async () => {
    await withAiReviewTestDb(async () => {
      await saveCareState(
        careState(
          {
            [KEY_256]: quiet({
              decisions: openDecisions([{ id: "D1", what: "Contrato" }])
            }),
            [KEY_300]: { ...quiet(), readySha: undefined }
          },
          { epicFts: ["FT-6161"], laneDay: DAY }
        )
      );
      const { deps } = harness({
        slackConfigured: () => true,
        collect: async () => {
          await patchPr(KEY_300, { conflictSha: "from-db" });
          return [
            rawPr({ review: "APPROVED", conversation: [comment(9, "aceito D1")] }),
            rawPr({ number: 300, review: "APPROVED" })
          ];
        },
        runAgent: async ({ pr }) => {
          await patchPr(pr.key, { readySha: "from-db" });
          return agentOk(pr.key, "agent-ok", []);
        }
      });

      await runRound(deps);

      const state = await loadCareState();
      expect(state.prs[KEY_256]).toMatchObject({ readySha: "from-db", last: "agent-ok" });
      expect(state.prs[KEY_256].applying).toBeUndefined();
      expect(state.prs[KEY_300]).toMatchObject({ conflictSha: "from-db", readySha: "sha1" });
    });
  });

  it("final save marks a closed PR from the re-read row", async () => {
    await withAiReviewTestDb(async () => {
      await saveCareState(careState({ "old#1": { threads: {}, conversation: {} } }, { laneDay: DAY }));
      const { deps } = harness({
        careSlugs: async () => undefined,
        collect: async () => {
          await patchPr("old#1", { last: "from-db" });
          return [];
        }
      });

      await runRound(deps);

      const state = await loadCareState();
      expect(state.prs["old#1"]).toMatchObject({
        closed: true,
        closedAt: "2026-12-15T13:30:00.000Z",
        last: "from-db"
      });
    });
  });

  it("final save keeps concurrent epicFts and appends the round classification", async () => {
    await withAiReviewTestDb(async () => {
      await saveCareState(careState({}, { epicFts: [], outsideFts: [], laneDay: DAY }));
      const { deps } = harness({
        slackConfigured: () => false,
        collect: async () => {
          await writeEpicFts(["FT-CONCURRENT"]);
          return [rawPr({ number: 7, ft: "FT-7", title: "FT-7 x" })];
        },
        classify: async () => new Map([["FT-7", true]])
      });

      await runRound(deps);

      expect((await loadCareState()).global.epicFts).toEqual(["FT-CONCURRENT", "FT-7"]);
    });
  });

  it("needsYou D10 stays settled when apply lands before the final save", async () => {
    await withAiReviewTestDb(async () => {
      await saveCareState(
        careState(
          {
            [KEY_117]: quiet({
              decisions: openDecisions([{ id: "D10", what: "Contrato" }])
            })
          },
          { epicFts: ["FT-6161"], laneDay: DAY }
        )
      );
      let releaseApply: (() => void) | undefined;
      const applyEntered = new Promise<void>((resolve) => {
        releaseApply = resolve;
      });
      const { deps, agents } = harness({
        jiraConfigured: () => false,
        collect: async () => [
          rawPr({
            repo: "customer-management-service",
            number: 117,
            mergeable: "CONFLICTING"
          })
        ],
        runAgent: async ({ pr }) => {
          agents.push(pr.key);
          return agentOk(pr.key, "ainda aberto", [{ id: "D10", what: "Contrato" }]);
        },
        listCards: async () => {
          releaseApply?.();
          const started = await startCareDecisionApply(
            { repo: "customer-management-service", pr: 117, ids: ["D10"] },
            {
              now: () => new Date(APPLY_AT),
              getLogin: async () => AUTHOR,
              collectOne: async () =>
                rawPr({
                  repo: "customer-management-service",
                  number: 117,
                  conversation: [comment(10, "recuso D10", "customer-management-service", 117)]
                }),
              runAgent: async ({ pr }) => agentOk(pr.key, "recusado", [])
            }
          );
          if (started.status !== "started") {
            throw new Error(`apply did not start: ${started.reason}`);
          }
          await started.done;
          return [];
        }
      });

      await runRound(deps);
      await applyEntered;

      const row = (await loadCareState()).prs[KEY_117];
      expect(row.settled).toEqual(
        expect.arrayContaining([expect.objectContaining({ id: "D10", action: "reject", at: APPLY_AT })])
      );
      expect(row.decisions?.items.map((item) => item.id) ?? []).not.toContain("D10");
      expect(row.applying?.ids ?? []).not.toContain("D10");
      expect(row.last).toBe("ainda aberto");
      expect(agents).toContain(KEY_117);
    });
  });

  it("laneSeen is saved when the agent fails", async () => {
    await withAiReviewTestDb(async () => {
      await saveCareState(
        careState(
          { [KEY_256]: { threads: {}, conversation: {}, hygieneSha: "sha1" } },
          { epicFts: ["FT-6161"], laneDay: DAY }
        )
      );
      const { deps } = harness({
        readCards: async () => [{ key: "FT-6161", status: "Backlog", summary: "card" }],
        collect: async () => [rawPr({ mergeable: "CONFLICTING" })],
        runAgent: async () => ({ ok: false, error: "boom" })
      });

      await runRound(deps);

      expect((await loadCareState()).prs[KEY_256].laneSeen).toBe(LANE);
    });
  });

  it("decision claim save writes only that PR key", async () => {
    await withAiReviewTestDb(async () => {
      await saveCareState(
        careState(
          {
            [KEY_256]: quiet({ decisions: openDecisions([{ id: "D1", what: "Contrato" }]) }),
            [KEY_1]: quiet({ last: "seed" })
          },
          { epicFts: ["FT-6161"], laneDay: DAY }
        )
      );
      await finishLegacyImport();
      const otherAt = await prUpdatedAt(KEY_1);
      const configAt = await configUpdatedAt();
      const { deps } = harness({
        collect: async () => [rawPr({ conversation: [comment(9, "aceito D1")] })],
        runAgent: async ({ pr }) => {
          const state = await loadCareState();
          expect(state.prs[KEY_256].applying?.ids).toContain("D1");
          expect(state.prs[KEY_256].applying?.source).toBe("round");
          expect(typeof state.prs[KEY_256].applying?.startedAt).toBe("string");
          expect(await prUpdatedAt(KEY_1)).toBe(otherAt);
          expect(await configUpdatedAt()).toBe(configAt);
          return agentOk(pr.key, "ok", []);
        }
      });

      await runRound(deps);
    });
  });

  it("agent failure save writes only that PR key", async () => {
    await withAiReviewTestDb(async () => {
      await saveCareState(
        careState(
          {
            [KEY_256]: quiet({ decisions: openDecisions([{ id: "D1", what: "Contrato" }]) }),
            [KEY_1]: quiet({ last: "seed" })
          },
          { epicFts: ["FT-6161"], laneDay: DAY }
        )
      );
      await finishLegacyImport();
      const otherAt = await prUpdatedAt(KEY_1);
      const configAt = await configUpdatedAt();
      const seen = held();
      const { deps } = harness({
        collect: async () => [rawPr({ conversation: [comment(9, "aceito D1")] })],
        runAgent: async () => {
          const state = await loadCareState();
          expect(state.prs[KEY_256].applying?.ids).toContain("D1");
          return { ok: false, error: "boom" };
        },
        listCards: async () => {
          await seen.run(async () => {
            const state = await loadCareState();
            expect(state.prs[KEY_256].applying).toBeUndefined();
            expect(await prUpdatedAt(KEY_1)).toBe(otherAt);
            expect(await configUpdatedAt()).toBe(configAt);
          });
          return [];
        }
      });

      await runRound(deps);
      seen.assert();
    });
  });

  it("channel save writes only global state", async () => {
    await withAiReviewTestDb(async () => {
      await saveCareState(
        careState({ [KEY_256]: quiet() }, { epicFts: ["FT-6161"], laneDay: DAY })
      );
      let stamp = 0;
      const seen = held();
      const { deps } = harness({
        slackConfigured: () => true,
        channelDue: async () => true,
        runChannel: async (state) => ({
          state: { ...state, marked: [...state.marked, "123.456"] },
          outcome: { marked: [{ ts: "123.456", permalink: null, prs: [KEY_256] }], partial: [] }
        }),
        collect: async () => {
          stamp = await patchPr(KEY_256, { last: "from-other-writer" });
          await writeEpicFts(["FT-CONCURRENT"]);
          return [rawPr({ review: "APPROVED" })];
        },
        sendDm: async () => {
          await seen.run(async () => {
            const state = await loadCareState();
            expect(state.global.channel.marked).toContain("123.456");
            expect(state.global.epicFts).toEqual(["FT-CONCURRENT"]);
            expect(await prUpdatedAt(KEY_256)).toBe(stamp);
          });
          return { ok: true, channel: "D1", ts: "ts", permalink: null, skipped: false };
        }
      });

      await runRound(deps);
      seen.assert();

      const state = await loadCareState();
      expect(state.global.epicFts).toEqual(["FT-CONCURRENT"]);
      expect(state.global.channel.marked).toContain("123.456");
      expect(state.prs[KEY_256].last).toBe("from-other-writer");
    });
  });

  it("decision apply success writes only its PR key", async () => {
    await withAiReviewTestDb(async () => {
      await saveCareState(
        careState({
          [KEY_117]: quiet({ decisions: openDecisions([{ id: "D10", what: "Contrato" }]) }),
          [KEY_1]: quiet({ last: "seed" })
        })
      );
      const otherAt = await prUpdatedAt(KEY_1);
      const configAt = await configUpdatedAt();
      const seen = held();
      const started = await startCareDecisionApply(
        { repo: "customer-management-service", pr: 117, ids: ["D10"] },
        {
          now: () => new Date(APPLY_AT),
          getLogin: async () => AUTHOR,
          collectOne: async () =>
            rawPr({
              repo: "customer-management-service",
              number: 117,
              conversation: [comment(10, "recuso D10", "customer-management-service", 117)]
            }),
          runAgent: async ({ pr }) => {
            await seen.run(async () => {
              const state = await loadCareState();
              expect(state.prs[KEY_117].applying?.ids).toContain("D10");
              expect(state.prs[KEY_117].applying?.source).toBe("decision");
              expect(await prUpdatedAt(KEY_1)).toBe(otherAt);
              expect(await configUpdatedAt()).toBe(configAt);
            });
            return agentOk(pr.key, "recusado", []);
          }
        }
      );
      if (started.status !== "started") {
        throw new Error(`apply did not start: ${started.reason}`);
      }
      await started.done;
      seen.assert();

      const row = (await loadCareState()).prs[KEY_117];
      expect(row.settled).toEqual(expect.arrayContaining([expect.objectContaining({ id: "D10", action: "reject" })]));
      expect(row.decisions?.items.map((item) => item.id) ?? []).not.toContain("D10");
      expect(await prUpdatedAt(KEY_1)).toBe(otherAt);
      expect(await configUpdatedAt()).toBe(configAt);
    });
  });

  it("decision apply clear writes only its PR key", async () => {
    const cases = ["agent not ok", "collect throws", "no login", "no commands"] as const;
    for (const name of cases) {
      await withAiReviewTestDb(async () => {
        await saveCareState(
          careState({
            [KEY_117]: quiet({ decisions: openDecisions([{ id: "D10", what: "Contrato" }]) }),
            [KEY_1]: quiet({ last: "seed" })
          })
        );
        const otherAt = await prUpdatedAt(KEY_1);
        const configAt = await configUpdatedAt();
        const seen = held();
        const assertScoped = async () => {
          expect(await prUpdatedAt(KEY_1)).toBe(otherAt);
          expect(await configUpdatedAt()).toBe(configAt);
        };
        const withCommand = () =>
          rawPr({
            repo: "customer-management-service",
            number: 117,
            conversation: [comment(10, "recuso D10", "customer-management-service", 117)]
          });
        const started = await startCareDecisionApply(
          { repo: "customer-management-service", pr: 117, ids: ["D10"] },
          {
            now: () => NOW,
            getLogin: async () => {
              if (name === "no login") {
                await seen.run(async () => {
                  const state = await loadCareState();
                  expect(state.prs[KEY_117].applying?.ids).toContain("D10");
                  await assertScoped();
                });
                return null;
              }
              return AUTHOR;
            },
            collectOne: async () => {
              await seen.run(async () => {
                const state = await loadCareState();
                expect(state.prs[KEY_117].applying?.ids).toContain("D10");
                await assertScoped();
              });
              if (name === "collect throws") {
                throw new Error("collect failed");
              }
              if (name === "no commands") {
                return rawPr({ repo: "customer-management-service", number: 117 });
              }
              return withCommand();
            },
            runAgent: async ({ pr }) => {
              if (name === "agent not ok") {
                await seen.run(async () => {
                  const state = await loadCareState();
                  expect(state.prs[KEY_117].applying?.ids).toContain("D10");
                  await assertScoped();
                });
                return { ok: false, error: "boom" };
              }
              return agentOk(pr.key, "ok", []);
            }
          }
        );
        if (started.status !== "started") {
          throw new Error(`${name}: apply did not start: ${started.reason}`);
        }
        await started.done;
        seen.assert();

        const row = (await loadCareState()).prs[KEY_117];
        expect(row.applying, name).toBeUndefined();
        await assertScoped();
      });
      resetCareAgentLocksForTests();
      resetCareRoundLockForTests();
      resetCareLiveHubForTests();
    }
  });

  it("overlapping round keeps D10 settled", async () => {
    await withAiReviewTestDb(async () => {
      await saveCareState(
        careState(
          {
            [KEY_117]: quiet({
              decisions: openDecisions([{ id: "D10", what: "Contrato" }])
            })
          },
          { epicFts: ["FT-6161"], laneDay: DAY }
        )
      );
      let releaseAgent: (() => void) | undefined;
      const agentBlocked = new Promise<void>((resolve) => {
        releaseAgent = resolve;
      });
      let markInsideAgent: (() => void) | undefined;
      const insideAgent = new Promise<void>((resolve) => {
        markInsideAgent = resolve;
      });
      const apply = await startCareDecisionApply(
        { repo: "customer-management-service", pr: 117, ids: ["D10"] },
        {
          now: () => new Date(APPLY_AT),
          getLogin: async () => AUTHOR,
          collectOne: async () =>
            rawPr({
              repo: "customer-management-service",
              number: 117,
              mergeable: "CONFLICTING",
              conversation: [comment(10, "recuso D10", "customer-management-service", 117)]
            }),
          runAgent: async ({ pr }) => {
            markInsideAgent?.();
            await agentBlocked;
            return agentOk(pr.key, "recusado", []);
          }
        }
      );
      if (apply.status !== "started") {
        throw new Error(`apply did not start: ${apply.reason}`);
      }
      await insideAgent;

      const seen = held();
      const { deps, agents } = harness({
        jiraConfigured: () => false,
        collect: async () => {
          const state = await loadCareState();
          expect(state.prs[KEY_117].decisions?.items.map((item) => item.id)).toContain("D10");
          return [
            rawPr({
              repo: "customer-management-service",
              number: 117,
              mergeable: "CONFLICTING",
              conversation: [comment(10, "recuso D10", "customer-management-service", 117)]
            })
          ];
        },
        listCards: async () => {
          releaseAgent?.();
          await apply.done;
          await seen.run(async () => {
            const settled = await loadCareState();
            expect(settled.prs[KEY_117].settled).toEqual(
              expect.arrayContaining([expect.objectContaining({ id: "D10", action: "reject" })])
            );
            expect(settled.prs[KEY_117].decisions?.items.map((item) => item.id) ?? []).not.toContain("D10");
          });
          return [];
        }
      });

      await runRound(deps);
      seen.assert();

      const row = (await loadCareState()).prs[KEY_117];
      expect(row.settled).toEqual(expect.arrayContaining([expect.objectContaining({ id: "D10", action: "reject" })]));
      expect(row.decisions?.items.map((item) => item.id) ?? []).not.toContain("D10");
      expect(agents).not.toContain(KEY_117);
      expect((await listCareRounds()).some((round) => round.log.includes(`${KEY_117}: agente já em andamento (mutex); pulo nesta rodada`))).toBe(
        true
      );
    });
  });

  it("agent failure keeps a settle that landed before the agent", async () => {
    await withAiReviewTestDb(async () => {
      await saveCareState(
        careState(
          { [KEY_117]: quiet({ decisions: openDecisions([{ id: "D10", what: "Contrato" }]) }) },
          { epicFts: ["FT-6161"], laneDay: DAY }
        )
      );
      const seen = held();
      const { deps, agents } = harness({
        jiraConfigured: () => false,
        collect: async () => [
          rawPr({
            repo: "customer-management-service",
            number: 117,
            mergeable: "CONFLICTING",
            conversation: [comment(10, "recuso D10", "customer-management-service", 117)]
          })
        ],
        listAllCards: async () => {
          await seen.run(() => settleD10(APPLY_AT));
          return [];
        },
        runAgent: async ({ pr }) => {
          agents.push(pr.key);
          return { ok: false, error: "boom" };
        }
      });

      await runRound(deps);
      seen.assert();

      const row = (await loadCareState()).prs[KEY_117];
      expect(row.settled).toEqual(
        expect.arrayContaining([expect.objectContaining({ id: "D10", action: "reject", at: APPLY_AT })])
      );
      expect(row.decisions?.items.map((item) => item.id) ?? []).not.toContain("D10");
      expect(agents).toContain(KEY_117);
    });
  });

  it("agent success keeps a settle that landed before the agent", async () => {
    await withAiReviewTestDb(async () => {
      await saveCareState(
        careState(
          { [KEY_117]: quiet({ decisions: openDecisions([{ id: "D10", what: "Contrato" }]) }) },
          { epicFts: ["FT-6161"], laneDay: DAY }
        )
      );
      const seen = held();
      const { deps, agents } = harness({
        jiraConfigured: () => false,
        collect: async () => [
          rawPr({
            repo: "customer-management-service",
            number: 117,
            mergeable: "CONFLICTING",
            conversation: [comment(10, "recuso D10", "customer-management-service", 117)]
          })
        ],
        listAllCards: async () => {
          await seen.run(() => settleD10(APPLY_AT));
          return [];
        },
        runAgent: async ({ pr }) => {
          agents.push(pr.key);
          return agentOk(pr.key, "ainda aberto", [{ id: "D10", what: "Contrato" }]);
        }
      });

      await runRound(deps);
      seen.assert();

      const row = (await loadCareState()).prs[KEY_117];
      expect(row.settled).toEqual(
        expect.arrayContaining([expect.objectContaining({ id: "D10", action: "reject", at: APPLY_AT })])
      );
      expect(row.decisions?.items.map((item) => item.id) ?? []).not.toContain("D10");
      expect(row.applying?.ids ?? []).not.toContain("D10");
      expect(row.last).toBe("ainda aberto");
      expect(agents).toContain(KEY_117);
    });
  });

  it("final save keeps a decision claim written after the agent", async () => {
    await withAiReviewTestDb(async () => {
      await saveCareState(
        careState({ [KEY_117]: quiet() }, { epicFts: ["FT-6161"], laneDay: DAY })
      );
      const { deps, agents } = harness({
        jiraConfigured: () => false,
        collect: async () => [
          rawPr({
            repo: "customer-management-service",
            number: 117,
            mergeable: "CONFLICTING"
          })
        ],
        runAgent: async ({ pr }) => {
          agents.push(pr.key);
          return agentOk(pr.key, "ok");
        },
        listCards: async () => {
          await patchPr(KEY_117, { applying: DECISION_CLAIM });
          return [];
        }
      });

      await runRound(deps);

      expect((await loadCareState()).prs[KEY_117].applying).toEqual(DECISION_CLAIM);
      expect(agents).toContain(KEY_117);
    });
  });

  it("laneSeen save keeps a decision claim on a mutex skip", async () => {
    await withAiReviewTestDb(async () => {
      await saveCareState(
        careState(
          {
            [KEY_117]: {
              threads: {},
              conversation: {},
              hygieneSha: "sha1",
              readySha: "sha1",
              applying: DECISION_CLAIM
            }
          },
          { epicFts: ["FT-6161"], laneDay: DAY }
        )
      );
      const release = tryAcquireCareAgentLock(KEY_117);
      if (!release) {
        throw new Error("lock was already held");
      }
      const { deps, agents } = harness({
        readCards: async () => [{ key: "FT-6161", status: "Backlog", summary: "card" }],
        collect: async () => [
          rawPr({
            repo: "customer-management-service",
            number: 117,
            mergeable: "CONFLICTING"
          })
        ]
      });
      try {
        await runRound(deps);
      } finally {
        release();
      }

      const row = (await loadCareState()).prs[KEY_117];
      expect(row.laneSeen).toBe(LANE);
      expect(row.applying).toEqual(DECISION_CLAIM);
      expect(agents).not.toContain(KEY_117);
    });
  });

  it("settled in the round start second stays settled", async () => {
    await withAiReviewTestDb(async () => {
      await saveCareState(
        careState(
          { [KEY_117]: quiet({ decisions: openDecisions([{ id: "D10", what: "Contrato" }]) }) },
          { epicFts: ["FT-6161"], laneDay: DAY }
        )
      );
      const seen = held();
      const { deps } = harness({
        now: () => new Date(SAME_SECOND),
        jiraConfigured: () => false,
        collect: async () => [
          rawPr({
            repo: "customer-management-service",
            number: 117,
            mergeable: "CONFLICTING"
          })
        ],
        runAgent: async ({ pr }) => agentOk(pr.key, "ainda aberto", [{ id: "D10", what: "Contrato" }]),
        listCards: async () => {
          await seen.run(() => settleD10(SAME_SECOND));
          return [];
        }
      });

      await runRound(deps);
      seen.assert();

      const row = (await loadCareState()).prs[KEY_117];
      expect(row.settled).toEqual(
        expect.arrayContaining([expect.objectContaining({ id: "D10", action: "reject", at: SAME_SECOND_AT })])
      );
      expect(row.decisions?.items.map((item) => item.id) ?? []).not.toContain("D10");
      expect(row.applying?.ids ?? []).not.toContain("D10");
    });
  });
});
