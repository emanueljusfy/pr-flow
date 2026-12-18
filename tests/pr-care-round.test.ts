import { afterEach, describe, expect, it, vi } from "vitest";
import { careAgentResultSchema, runCareAgent } from "@/modules/pr-care/lib/agent";
import { applyCareHygiene, collectCarePrs, ghJson, resolveCareOrphanFtEvidence } from "@/modules/pr-care/lib/collect";
import type { CareResult } from "@/modules/pr-care/lib/domain";
import { CARE_MINE_STATUS_JQL, CARE_ORPHAN_GRACE_MS } from "@/modules/pr-care/lib/domain";
import { classifyCareFts, moveCareJiraCard, pickCareTransition, readCareJiraCards } from "@/modules/pr-care/lib/jira";
import { convertLegacyCareState } from "@/modules/pr-care/lib/legacy-import";
import type { CareLiveGraph, CareLiveSnapshot } from "@/modules/pr-care/lib/live-graph";
import { getCareLiveSnapshot, resetCareLiveHubForTests } from "@/modules/pr-care/lib/live-hub";
import {
  getCareConfig,
  insertCareRound,
  listCareRounds,
  loadCareState,
  saveCareState,
  updateCareConfig
} from "@/modules/pr-care/lib/repository";
import {
  resetCareRoundLockForTests,
  runCareCronTick,
  startCareRound,
  type CareRoundDeps
} from "@/modules/pr-care/lib/round-service";
import { readPrDecisionLookup } from "@/modules/pr-decisions/lib/cuidar-prs-state";
import type { CommandOutput } from "@/modules/prs/lib/gh-client";
import { withAiReviewTestDb } from "./pr-ai-review-test-db";
import { AUTHOR, NOW, careState, rawPr, thread } from "./pr-care-fixtures";

vi.mock("@/modules/observability/lib/system-logger", () => ({ writeSystemLogFireAndForget: vi.fn() }));

type Sent = { text: string; threadTs?: string; buttons?: unknown[] };

function harness(overrides: Partial<CareRoundDeps> = {}) {
  const sent: Sent[] = [];
  const agents: string[] = [];
  const hygiene: unknown[] = [];
  const moved: string[] = [];
  const deps: CareRoundDeps = {
    now: () => NOW,
    getLogin: async () => AUTHOR,
    collect: async () => [],
    // Test DB has no careEnabled rows; keep legacy closed detection for harness collect doubles.
    careSlugs: async () => undefined,
    jiraConfigured: () => true,
    classify: async () => new Map(),
    readCards: async () => [],
    moveCard: async (move) => {
      moved.push(`${move.ft}:${move.to}`);
    },
    orphanEvidence: async (fts) => new Map(fts.map((ft) => [ft, { merged: [], closedUnmerged: [] }])),
    readCard: async () => "card",
    runAgent: async ({ pr }) => {
      agents.push(pr.key);
      return { ok: true, result: { key: pr.key, threads: {}, commits: [], pushed: false, waiting: "", summary: "ok" } };
    },
    hygiene: async (input) => {
      hygiene.push(input);
      return [];
    },
    slackConfigured: () => true,
    channelDue: async () => false,
    runChannel: async (state) => ({ state, outcome: { marked: [], partial: [] } }),
    sendDm: async (input) => {
      sent.push({ text: input.text, threadTs: input.threadTs, buttons: input.buttons });
      return { ok: true, channel: "D1", ts: `ts${sent.length}`, permalink: null, skipped: false };
    },
    readLegacy: async () => null,
    baseUrl: "http://app",
    ...overrides
  };
  return { deps, sent, agents, hygiene, moved };
}

async function runRound(deps: CareRoundDeps) {
  const started = await startCareRound("manual", deps);
  if (started.status !== "started") {
    throw new Error("round did not start");
  }
  return started.done;
}

describe("PR care round", () => {
  afterEach(() => {
    resetCareRoundLockForTests();
    resetCareLiveHubForTests();
  });

  it("classifies, moves the lane, runs the agent, applies hygiene, sends the DM and records it all", async () => {
    await withAiReviewTestDb(async () => {
      const conflicted = rawPr({ ft: "FT-7", title: "FT-7 x", mergeable: "CONFLICTING", assignees: [], requestedReviewers: [], threads: [thread()] });
      const agentResult: CareResult = {
        key: conflicted.key,
        conflict: "resolved",
        threads: { T1: "precisa_de_voce" },
        commits: [{ url: "https://github.com/c/1", description: "merge" }],
        pushed: true,
        needsYou: [{ what: "Muda contrato", link: thread().url, proposal: "Sugiro (a)" }],
        waiting: "",
        summary: "conflito resolvido"
      };
      const { deps, sent, agents, hygiene, moved } = harness({
        collect: async () => [conflicted],
        classify: async (fts) => new Map(fts.map((ft) => [ft, true])),
        readCards: async () => [{ key: "FT-7", status: "Backlog", summary: "card" }],
        runAgent: async ({ pr, card, agentId, model }) => {
          agents.push(`${pr.key}|${pr.context}|${card}|${agentId}|${model}`);
          return { ok: true, result: agentResult };
        }
      });

      const outcome = await runRound(deps);

      expect(outcome).toMatchObject({ attention: 1, agents: 1, changed: true });
      expect(agents).toEqual([`${conflicted.key}|gdc|card|kiro|claude-sonnet-5-5`]);
      expect(moved).toEqual(["FT-7:Revisar"]);
      expect(hygiene).toEqual([{ repo: conflicted.repo, number: 256, assignee: AUTHOR, reviewers: ["leocaldeirajusfy"] }]);
      expect(sent).toHaveLength(1);
      expect(sent[0].text).toContain("| 🔧 Consertei |");
      expect(sent[0].text).toContain("FT-7](https://jusfy.atlassian.net/browse/FT-7) Backlog → Revisar");
      expect(sent[0].text).toContain("use o botão Decidir");
      expect(sent[0].buttons).toEqual([{ text: "Decidir jusfy-lawsuit-front#256 (1)", url: "http://app/prs/decisoes?repo=jusfy-lawsuit-front&pr=256&ids=D1" }]);
      expect(sent.every((message) => !message.threadTs)).toBe(true);

      const state = await loadCareState();
      expect(state.global.epicFts).toEqual(["FT-7"]);
      expect(state.prs[conflicted.key]).toMatchObject({
        threads: { T1: 100 },
        conflictSha: "sha1",
        hygieneSha: "sha1",
        laneSeen: "FT-7|false",
        last: "conflito resolvido",
        decisions: { items: [{ id: "D1", what: "Muda contrato" }] }
      });
      const rounds = await listCareRounds();
      expect(rounds[0]).toMatchObject({ trigger: "manual", status: "succeeded" });
      expect(rounds[0].log).toContain("agente em jusfy-lawsuit-front#256");
      expect((await getCareConfig()).legacyImported).toBe(true);

      const live = await getCareLiveSnapshot();
      const liveAgent = live.graph?.agents.find((agent) => agent.prKey === conflicted.key);
      expect(liveAgent).toMatchObject({ status: "succeeded", summary: "conflito resolvido" });
      expect(liveAgent?.pending).not.toContain("conflict");

      const lookup = await readPrDecisionLookup(conflicted.repo, 256);
      expect(lookup).toMatchObject({ status: "ok", items: [{ id: "D1", o_que: "Muda contrato", proposta: "Sugiro (a)" }] });

      const tidy = { ...conflicted, assignees: [AUTHOR], requestedReviewers: ["leocaldeirajusfy"] };
      const second = harness({ collect: async () => [tidy], readCards: async () => [{ key: "FT-7", status: "Revisar", summary: "" }] });
      expect(await runRound(second.deps)).toMatchObject({ attention: 0, agents: 0, changed: false });
      expect(second.agents).toEqual([]);
      expect(second.sent).toHaveLength(0);
      expect((await listCareRounds()).some((round) => round.log.includes("DM omitida (sem mudança desde a última rodada)"))).toBe(
        true
      );
    });
  });

  it("moves orphan mine cards to Finalizado when merged evidence exists", async () => {
    await withAiReviewTestDb(async () => {
      await saveCareState(careState());
      const merged = [{ pr: "repo#9", url: "https://github.com/jusfy/repo/pull/9", draft: false }];
      const { deps, moved, sent } = harness({
        collect: async () => [],
        readCards: async () => [
          { key: "FT-8", status: "Revisar", summary: "órfão", mine: true },
          { key: "FT-9", status: "Executando", summary: "sem pr", mine: true }
        ],
        orphanEvidence: async () =>
          new Map([
            ["FT-8", { merged, closedUnmerged: [] }],
            ["FT-9", { merged: [], closedUnmerged: [] }]
          ])
      });

      const outcome = await runRound(deps);

      expect(outcome).toMatchObject({ changed: true });
      expect(moved).toEqual(["FT-8:Finalizado"]);
      expect(sent[0].text).toContain("FT-8](https://jusfy.atlassian.net/browse/FT-8) Revisar → Finalizado");
      expect(sent[0].text).toContain("repo#9");
      expect(sent[0].text).toContain("em Executando sem PR aberto (não achei PR aberto nem mergeado)");
    });
  });

  it("moves orphan cards when a PR just closed even if the daily lane check already ran", async () => {
    await withAiReviewTestDb(async () => {
      await saveCareState(
        careState(
          {
            "repo#9": {
              threads: {},
              conversation: {},
              ft: "FT-8",
              url: "https://github.com/jusfy/repo/pull/9"
            }
          },
          { laneDay: "2026-12-15" }
        )
      );
      const includeMine: boolean[] = [];
      const merged = [{ pr: "repo#9", url: "https://github.com/jusfy/repo/pull/9", draft: false }];
      const { deps, moved } = harness({
        collect: async () => [],
        readCards: async (_fts, mine) => {
          includeMine.push(mine);
          return [{ key: "FT-8", status: "Revisar", summary: "órfão", mine: true }];
        },
        orphanEvidence: async () => new Map([["FT-8", { merged, closedUnmerged: [] }]])
      });

      await runRound(deps);

      expect(includeMine).toEqual([true]);
      expect(moved).toEqual(["FT-8:Finalizado"]);
      const state = await loadCareState();
      expect(state.global.laneDay).toBe("2026-12-15");
      expect(state.prs["repo#9"]?.closed).toBe(true);
    });
  });

  it("does not stamp laneDay when a Finalizado move fails", async () => {
    await withAiReviewTestDb(async () => {
      await saveCareState(careState());
      const merged = [{ pr: "repo#9", url: "https://github.com/jusfy/repo/pull/9", draft: false }];
      const { deps } = harness({
        collect: async () => [],
        readCards: async () => [{ key: "FT-8", status: "Revisar", summary: "órfão", mine: true }],
        orphanEvidence: async () => new Map([["FT-8", { merged, closedUnmerged: [] }]]),
        moveCard: async () => {
          throw new Error("sem transição direta de Revisar para Finalizado");
        }
      });

      await runRound(deps);

      const state = await loadCareState();
      expect(state.global.laneDay).toBeNull();
    });
  });

  it("keeps a failed agent's work pending and still records the rest", async () => {
    await withAiReviewTestDb(async () => {
      await saveCareState(careState());
      const broken = rawPr({ mergeable: "CONFLICTING" });
      const draft = rawPr({ number: 2, draft: true, threads: [thread()] });
      const { deps, sent, agents } = harness({
        collect: async () => [broken, draft],
        jiraConfigured: () => false,
        runAgent: async ({ pr }) => {
          agents.push(pr.key);
          return { ok: false, error: "passou do tempo" };
        }
      });

      await runRound(deps);

      expect(agents).toEqual([broken.key]);
      expect(sent[0].text).toContain("⚠️ agente falhou em [jusfy-lawsuit-front#256]");
      expect(sent[0].text).toContain("está em draft e tem comentário novo; não tratei");
      expect(sent[0].text).toContain("Jira não configurado no PR Flow: raias não conferidas");
      const state = await loadCareState();
      expect(state.prs[broken.key]?.conflictSha).toBeUndefined();
      expect(state.prs[draft.key]).toMatchObject({ threads: { T1: 100 } });
      expect(state.prs[draft.key].laneSeen).toBeUndefined();
    });
  });

  it("tells the owner when an agent tried to reopen a settled subject", async () => {
    await withAiReviewTestDb(async () => {
      const said = { id: "conversa:2", author: "leocaldeirajusfy", text: "🔴", version: "2026-12-15T13:00:00Z", url: "https://c/2" };
      const raw = rawPr({ mergeable: "CONFLICTING", conversation: [said] });
      await saveCareState(
        careState({
          [raw.key]: {
            threads: {},
            conversation: { "conversa:2": said.version },
            lastDecisionId: 1,
            settled: [{ id: "D1", action: "accept", what: "Eventos", commentUrl: "u", at: "2026-12-15T13:10:00Z" }]
          }
        })
      );
      const { deps, sent } = harness({
        collect: async () => [raw],
        runAgent: async ({ pr }) => ({
          ok: true,
          result: { key: pr.key, threads: {}, commits: [], pushed: false, waiting: "", summary: "ok", needsYou: [{ what: "🔴 de novo", link: said.url }] }
        })
      });

      await runRound(deps);

      expect((await loadCareState()).prs[raw.key].decisions).toBeUndefined();
      expect(sent[0].text).toContain("um assunto que você já decidiu: 🔴 de novo");
    });
  });

  it("does not mark the reminder when the DM fails, and survives a Slack-less setup", async () => {
    await withAiReviewTestDb(async () => {
      const ready = rawPr({ review: "APPROVED" });
      await saveCareState(careState({ [ready.key]: { threads: {}, conversation: {}, laneSeen: "FT-6161|false" } }, { laneDay: "2026-12-15" }));
      await updateCareConfig({ legacyImportedAt: NOW });

      const failing = harness({
        collect: async () => [ready],
        sendDm: async () => {
          throw new Error("slack fora");
        }
      });
      await runRound(failing.deps);
      expect((await loadCareState()).prs[ready.key].readySha).toBeUndefined();
      expect((await listCareRounds())[0]).toMatchObject({ status: "succeeded" });
      expect((await listCareRounds())[0].log).toContain("DM falhou (slack fora)");

      const noSlack = harness({ collect: async () => [ready], slackConfigured: () => false });
      await runRound(noSlack.deps);
      expect(noSlack.sent).toEqual([]);
      expect((await loadCareState()).prs[ready.key].readySha).toBeUndefined();

      const ok = harness({ collect: async () => [ready] });
      await runRound(ok.deps);
      expect(ok.sent[0].text).toContain("| ✅ Pronto para merge |");
      expect((await loadCareState()).prs[ready.key].readySha).toBe("sha1");
    });
  });

  it("keeps every open PR on the live graph when the round finishes with no agent work", async () => {
    await withAiReviewTestDb(async () => {
      const quiet = rawPr({ review: "" });
      await saveCareState(
        careState(
          { [quiet.key]: { threads: {}, conversation: {}, laneSeen: "FT-6161|false", hygieneSha: "sha1" } },
          { laneDay: "2026-12-15" }
        )
      );
      await updateCareConfig({ legacyImportedAt: NOW });

      const graphs: CareLiveGraph[] = [];
      const { deps } = harness({
        collect: async () => [quiet],
        publishLive: async (input) => {
          graphs.push(structuredClone(input.graph));
          const snapshot: CareLiveSnapshot = {
            roundId: input.roundId,
            status: input.status,
            graph: structuredClone(input.graph)
          };
          return snapshot;
        }
      });

      await runRound(deps);

      const done = graphs.at(-1);
      expect(done?.orchestrator.phase).toBe("done");
      expect(done?.agents.map((agent) => agent.prKey)).toEqual([quiet.key]);
      expect(done?.agents[0]?.status).toBe("watching");
    });
  });

  it("imports the old skill's state once and reads the merge channel when due", async () => {
    await withAiReviewTestDb(async () => {
      const legacy = convertLegacyCareState({ fts_epico: ["FT-6161"], prs: { "old#1": { sha: "s" } } }, { marcadas: ["1"] });
      const channelRuns: string[][] = [];
      const { deps, sent } = harness({
        readLegacy: async () => legacy,
        channelDue: async () => true,
        runChannel: async (state) => {
          channelRuns.push(state.marked);
          return {
            state: { ...state, marked: [...state.marked, "2"], lastReadAt: 9 },
            outcome: { marked: [{ ts: "2", permalink: "https://slack/p2", prs: ["a#1"] }], partial: [] }
          };
        }
      });
      await runRound(deps);
      expect(channelRuns).toEqual([["1"]]);
      expect(sent[0].text).toContain("🚀 **Avisei merge:** [thread](https://slack/p2) — a#1");
      const state = await loadCareState();
      expect(state.global.channel).toEqual({ marked: ["1", "2"], tracked: [], lastReadAt: 9 });
      expect(state.prs["old#1"]).toMatchObject({ sha: "s", closed: true });

      const again = harness({ readLegacy: async () => convertLegacyCareState({ prs: { "other#2": {} } }, null) });
      await runRound(again.deps);
      expect(Object.keys((await loadCareState()).prs)).toEqual(["old#1"]);
    });
  });

  it("fails the round without a GitHub login and frees the lock", async () => {
    await withAiReviewTestDb(async () => {
      const { deps } = harness({ getLogin: async () => null });
      expect(await runRound(deps)).toBeNull();
      expect((await listCareRounds())[0]).toMatchObject({ status: "failed" });
      expect((await startCareRound("manual", harness().deps)).status).toBe("started");
    });
  });

  it("ticks only when enabled and due, one round at a time, and schedules the next from the end", async () => {
    await withAiReviewTestDb(async () => {
      const { deps } = harness();
      expect(await runCareCronTick(deps)).toEqual({ status: "disabled" });
      await updateCareConfig({ enabled: true, nextRunAt: new Date(NOW.getTime() + 60_000) });
      expect(await runCareCronTick(deps)).toEqual({ status: "not_due" });
      await updateCareConfig({ nextRunAt: NOW });

      let release: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => (release = resolve));
      const slow = harness({
        collect: async () => {
          await gate;
          return [];
        }
      });
      const first = runCareCronTick(slow.deps);
      await vi.waitFor(async () => expect((await listCareRounds())[0]?.status).toBe("running"));
      expect(await runCareCronTick(deps)).toEqual({ status: "busy" });
      release();
      expect(await first).toMatchObject({ status: "ran" });

      const next = new Date((await getCareConfig()).nextRunAt).getTime();
      expect(next).toBeGreaterThan(Date.now() + 4 * 60_000);
      expect((await listCareRounds())[0]).toMatchObject({ trigger: "cron", status: "succeeded" });
    });
  });

  it("reclaims a running round left by a dead process on every cron tick", async () => {
    await withAiReviewTestDb(async () => {
      const { deps } = harness();
      await updateCareConfig({ enabled: true, nextRunAt: new Date(NOW.getTime() + 60_000) });
      const orphanId = await insertCareRound("cron", new Date(NOW.getTime() - CARE_ORPHAN_GRACE_MS - 60_000));
      resetCareRoundLockForTests();

      expect(await runCareCronTick(deps)).toEqual({ status: "not_due" });

      const orphan = (await listCareRounds()).find((round) => round.id === orphanId);
      expect(orphan).toMatchObject({
        status: "failed",
        summary: "Rodada interrompida (processo reiniciado)."
      });

      await updateCareConfig({ nextRunAt: NOW });
      expect(await runCareCronTick(deps)).toMatchObject({ status: "ran" });
      const rounds = await listCareRounds();
      expect(rounds[0]).toMatchObject({ trigger: "cron", status: "succeeded" });
      expect(rounds[0].id).not.toBe(orphanId);
    });
  });

  it("does not reclaim a fresh running round as an orphan", async () => {
    await withAiReviewTestDb(async () => {
      const { deps } = harness();
      await updateCareConfig({ enabled: true, nextRunAt: new Date(NOW.getTime() + 60_000) });
      const liveId = await insertCareRound("manual", new Date(NOW.getTime() - 60_000));
      resetCareRoundLockForTests();

      expect(await runCareCronTick(deps)).toEqual({ status: "not_due" });
      expect((await listCareRounds()).find((round) => round.id === liveId)).toMatchObject({
        status: "running"
      });
    });
  });

  it("does not re-request Leo without an author commit", async () => {
    await withAiReviewTestDb(async () => {
      const pr = rawPr({
        number: 117,
        repo: "customer-management-service",
        assignees: [AUTHOR],
        requestedReviewers: [],
        reviews: { leocaldeirajusfy: "COMMENTED" },
        reviewSubmittedAt: { leocaldeirajusfy: "2026-12-18T13:51:00Z" },
        headCommits: [],
        threads: [],
        conversation: []
      });
      const { deps, hygiene } = harness({
        collect: async () => [pr],
        classify: async (fts) => new Map(fts.map((ft) => [ft, true])),
        readCards: async () => [{ key: "FT-6161", status: "Revisar", summary: "" }]
      });
      await runRound(deps);
      expect(hygiene.some((call) => (call as { reviewers: string[] }).reviewers.includes("leocaldeirajusfy"))).toBe(
        false
      );
    });
  });

  it("re-requests Leo after an author commit", async () => {
    await withAiReviewTestDb(async () => {
      const pr = rawPr({
        number: 117,
        repo: "customer-management-service",
        assignees: [AUTHOR],
        requestedReviewers: [],
        reviews: { leocaldeirajusfy: "COMMENTED" },
        reviewSubmittedAt: { leocaldeirajusfy: "2026-12-18T13:51:00Z" },
        headCommits: [
          { oid: "aaa111", committedAt: "2026-12-18T14:00:00Z", authorLogin: AUTHOR, parentCount: 1 }
        ],
        threads: [],
        conversation: []
      });
      const { deps, hygiene } = harness({
        collect: async () => [pr],
        classify: async (fts) => new Map(fts.map((ft) => [ft, true])),
        readCards: async () => [{ key: "FT-6161", status: "Revisar", summary: "" }]
      });
      await runRound(deps);
      expect(hygiene).toEqual([
        { repo: "customer-management-service", number: 117, assignee: null, reviewers: ["leocaldeirajusfy"] }
      ]);
    });
  });
});

describe("PR care GitHub and Jira calls", () => {
  const ok = (stdout: unknown): CommandOutput => ({ stdout: JSON.stringify(stdout), stderr: "", exitCode: 0 });

  it("collects a PR with its threads and conversation", async () => {
    const calls: string[][] = [];
    const run = async (args: string[]): Promise<CommandOutput> => {
      calls.push(args);
      if (args[0] === "search") {
        return ok([{ repository: { name: "lilsuit" }, number: 9 }]);
      }
      if (args[0] === "pr") {
        return ok({
          number: 9, title: "ajuste", url: "https://github.com/jusfy/lilsuit/pull/9", isDraft: false,
          headRefName: "fix/ft-12-x", headRefOid: "abc", baseRefName: "main", body: "ver https://jusfy.atlassian.net/browse/FT-12",
          mergeable: "MERGEABLE", reviewDecision: "", statusCheckRollup: [{ conclusion: "FAILURE", name: "lint" }],
          assignees: [{ login: AUTHOR }], reviewRequests: [{ login: "leo" }, { slug: "tech-leads" }],
          latestReviews: [{ author: { login: "leo" }, state: "COMMENTED" }]
        });
      }
      return ok({
        data: { repository: { pullRequest: {
          reviewThreads: { nodes: [
            { id: "T1", isResolved: false, isOutdated: true, path: "a.ts", line: null,
              first: { nodes: [{ author: { login: "coderabbitai", __typename: "Bot" }, body: "sugestão" }] },
              last: { nodes: [{ databaseId: 7, author: { login: AUTHOR }, body: "feito", url: "u7" }] } },
            { id: "T2", isResolved: true, isOutdated: false, path: "b.ts", line: 1,
              first: { nodes: [{ author: { login: "leo" }, body: "x" }] },
              last: { nodes: [{ databaseId: 8, author: { login: "leo" }, body: "x", url: "u8" }] } }
          ] },
          comments: { nodes: [
            { databaseId: 1, updatedAt: "v1", author: { login: "leo", __typename: "User" }, body: "re-review", url: "c1" },
            { databaseId: 2, updatedAt: "v2", author: { login: "coderabbitai", __typename: "Bot" }, body: "bot", url: "c2" },
            { databaseId: 3, updatedAt: "v3", author: { login: AUTHOR }, body: "ok. Resposta da rotina de PRs do Emanuel.", url: "c3" },
            { databaseId: 4, updatedAt: "v4", author: { login: AUTHOR }, body: "aceito D1", url: "c4" },
            { databaseId: 5, updatedAt: "v5", author: { login: AUTHOR }, url: "c5",
              body: `**Vou fazer:** ${"x".repeat(5000)} Resposta da rotina de PRs do Emanuel. <!-- pr-flow:decisao D2 aceito -->` }
          ] },
          reviews: { nodes: [
            { state: "APPROVED", submittedAt: "v2", author: { login: "leo", __typename: "User" }, body: "liberado pelo card", url: "r1" },
            { state: "APPROVED", submittedAt: "v2", author: { login: "leo", __typename: "User" }, body: "", url: "r2" },
            { state: "COMMENTED", submittedAt: "v2", author: { login: "coderabbitai", __typename: "Bot" }, body: "bot", url: "r3" },
            { state: "PENDING", submittedAt: null, author: { login: AUTHOR }, body: "rascunho", url: "r4" }
          ] }
        } } }
      });
    };

    const [pr] = await collectCarePrs(AUTHOR, run, ["jusfy/lilsuit"]);

    expect(calls[0].slice(0, 8)).toEqual(["search", "prs", "--owner", "jusfy", "--author", AUTHOR, "--state", "open"]);
    expect(pr).toMatchObject({
      key: "lilsuit#9", sha: "abc", ft: "FT-12", titleHasFt: false, bodyHasCard: true, review: "",
      checks: { ok: 0, failed: 1, pending: 0, failures: ["lint"] },
      requestedReviewers: ["leo", "tech-leads"], reviews: { leo: "COMMENTED" }
    });
    expect(pr.threads).toEqual([
      expect.objectContaining({ id: "T1", bot: true, outdated: true, lastId: 7, awaitsReply: false, line: null })
    ]);
    expect(pr.conversation.map((item) => item.id)).toEqual(["conversa:1", "conversa:4", "conversa:5"]);
    expect(pr.conversation[2].text).toMatch(/pr-flow:decisao D2 aceito -->$/);
    expect(pr.history.map((entry) => [entry.kind, entry.state, entry.url])).toEqual([
      ["review", "APPROVED", "r1"],
      ["routine", undefined, "c3"],
      ["owner", undefined, "c4"],
      ["owner", undefined, "c5"]
    ]);
  });

  it("retries a GitHub 5xx and gives up on other errors", async () => {
    let attempts = 0;
    const flaky = async (): Promise<CommandOutput> =>
      ++attempts < 3 ? { stdout: "", stderr: "HTTP 502", exitCode: 1 } : ok({ fine: true });
    expect(await ghJson(["api", "x"], flaky, 0)).toEqual({ fine: true });
    await expect(ghJson(["api", "x"], async () => ({ stdout: "", stderr: "not found", exitCode: 1 }), 0)).rejects.toThrow(/not found/);
  });

  it("asks for assignee and reviewers and reports each failure", async () => {
    const calls: string[][] = [];
    const errors = await applyCareHygiene({ repo: "r", number: 3, assignee: AUTHOR, reviewers: ["a", "b"] }, async (args) => {
      calls.push(args);
      return args[3].endsWith("assignees") ? { stdout: "", stderr: "boom", exitCode: 1 } : { stdout: "{}", stderr: "", exitCode: 0 };
    });
    expect(errors).toEqual(["assignee: boom"]);
    expect(calls[1]).toEqual(["api", "-X", "POST", "repos/jusfy/r/pulls/3/requested_reviewers", "-f", "reviewers[]=a", "-f", "reviewers[]=b"]);
  });

  it("classifies children and grandchildren of the epic", async () => {
    const parents: Record<string, string | null> = { "FT-1": "FT-3866", "FT-2": "FT-50", "FT-3": "FT-60", "FT-4": null, "FT-50": "FT-3866", "FT-60": "FT-1" };
    const fetchJira = (async (_path: string, init?: { body?: unknown }) => {
      const jql = JSON.parse(String(init?.body)).jql as string;
      const keys = jql.match(/FT-\d+/g) ?? [];
      return { issues: keys.filter((key) => key in parents).map((key) => ({ key, fields: { parent: parents[key] ? { key: parents[key] } : null } })) };
    }) as typeof import("@/modules/jira/lib/jira-client").jiraFetch;
    expect([...(await classifyCareFts(["FT-1", "FT-2", "FT-3", "FT-4", "FT-99"], fetchJira))]).toEqual([
      ["FT-1", true], ["FT-2", true], ["FT-3", false], ["FT-4", false]
    ]);
  });

  it("prefers the in-progress Revisar when two transitions share the name", () => {
    expect(
      pickCareTransition(
        [
          { id: "91", to: { name: "Revisar", statusCategory: { key: "done" } } },
          { id: "101", to: { name: "Revisar", statusCategory: { key: "indeterminate" } } }
        ],
        "Revisar"
      )?.id
    ).toBe("101");
  });

  it("reads cards, and moves one only through a direct transition, commenting after", async () => {
    const requests: Array<{ path: string; body: unknown }> = [];
    const fetchJira = (async (path: string, init?: { body?: unknown }) => {
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      requests.push({ path, body });
      if (path === "/search/jql") {
        if (body.jql.startsWith("assignee")) {
          expect(body.jql).toContain(CARE_MINE_STATUS_JQL);
          return {
            issues: [
              { key: "FT-1", fields: { summary: "um", status: { name: "Revisar" } } },
              { key: "FT-9", fields: { summary: "nove", status: { name: "Executando" } } }
            ]
          };
        }
        return { issues: [{ key: "FT-1", fields: { summary: "um", status: { name: "Revisar" } } }] };
      }
      if (path.endsWith("/transitions") && !body) {
        return { transitions: [{ id: "31", to: { name: "Revisar" } }] };
      }
      if (path.endsWith("/transitions")) {
        throw new SyntaxError("Unexpected end of JSON input");
      }
      return {};
    }) as typeof import("@/modules/jira/lib/jira-client").jiraFetch;

    expect(await readCareJiraCards(["FT-1"], true, fetchJira)).toEqual([
      { key: "FT-1", status: "Revisar", summary: "um", mine: true },
      { key: "FT-9", status: "Executando", summary: "nove", mine: true }
    ]);

    requests.length = 0;
    const move = { ft: "FT-1", from: "Backlog", to: "Revisar", summary: "", prs: [{ pr: "r#1", url: "https://u", draft: false }] };
    await moveCareJiraCard(move, NOW, fetchJira);
    expect(requests.map((request) => request.path)).toEqual(["/issue/FT-1/transitions", "/issue/FT-1/transitions", "/issue/FT-1/comment"]);
    expect(requests[1].body).toEqual({ transition: { id: "31" } });
    expect(JSON.stringify(requests[2].body)).toContain("Movido de Backlog para Revisar pela rotina de PRs do Emanuel (15/12 10:30).");
    expect(JSON.stringify(requests[2].body)).toContain("r#1 (https://u) — aguardando review");
    await expect(moveCareJiraCard({ ...move, to: "Executando" }, NOW, fetchJira)).rejects.toThrow(/sem transição direta/);

    requests.length = 0;
    const finishFetch = (async (path: string, init?: { body?: unknown }) => {
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      requests.push({ path, body });
      if (path.endsWith("/transitions") && !body) {
        return { transitions: [{ id: "41", to: { name: "Finalizado" } }] };
      }
      if (path.endsWith("/transitions")) {
        throw new SyntaxError("Unexpected end of JSON input");
      }
      return {};
    }) as typeof import("@/modules/jira/lib/jira-client").jiraFetch;
    await moveCareJiraCard(
      { ft: "FT-8", from: "Revisar", to: "Finalizado", summary: "", prs: [{ pr: "r#9", url: "https://u/9", draft: false }] },
      NOW,
      finishFetch
    );
    expect(JSON.stringify(requests[2].body)).toContain("PRs mergeados: r#9 (https://u/9)");
    expect(JSON.stringify(requests[2].body)).not.toContain("aguardando review");
  });

  it("resolves orphan FT evidence from closed care state and merged search", async () => {
    const state = careState({
      "repo#1": { threads: {}, conversation: {}, closed: true, ft: "FT-10", url: "https://github.com/jusfy/repo/pull/1" },
      "repo#2": { threads: {}, conversation: {}, closed: true, ft: "FT-11", url: "https://github.com/jusfy/repo/pull/2" }
    });
    const calls: string[][] = [];
    const evidence = await resolveCareOrphanFtEvidence(
      ["FT-10", "FT-11", "FT-12"],
      state,
      AUTHOR,
      async (args) => {
        calls.push(args);
        if (args[0] === "pr" && args[1] === "view") {
          const number = args[2];
          return {
            stdout: JSON.stringify({ state: number === "1" ? "MERGED" : "CLOSED", mergedAt: number === "1" ? "2026-12-14T12:00:00Z" : null }),
            stderr: "",
            exitCode: 0
          };
        }
        if (args[0] === "search") {
          const ft = args.at(-1);
          return {
            stdout: JSON.stringify(
              ft === "FT-12"
                ? [{ repository: { name: "other" }, number: 3, url: "https://github.com/jusfy/other/pull/3", title: "FT-12 done" }]
                : []
            ),
            stderr: "",
            exitCode: 0
          };
        }
        return { stdout: "[]", stderr: "", exitCode: 0 };
      }
    );
    expect([...evidence.get("FT-10")!.merged.map((pr) => pr.pr)]).toEqual(["repo#1"]);
    expect([...evidence.get("FT-11")!.closedUnmerged.map((pr) => pr.pr)]).toEqual(["repo#2"]);
    expect([...evidence.get("FT-12")!.merged.map((pr) => pr.pr)]).toEqual(["other#3"]);
    const searched = calls.filter((args) => args[0] === "search").map((args) => args.at(-1)).sort();
    expect(searched).toEqual(["FT-11", "FT-12"]);
  });
});

describe("runCareAgent", () => {
  it("reads the result file the agent leaves and reports when it does not", async () => {
    const fs = await import("node:fs/promises");
    const os = await import("node:os");
    const path = await import("node:path");
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "pr-care-agent-"));
    vi.stubEnv("PR_CARE_WORK_DIR", dir);
    vi.stubEnv("PR_CARE_REPOS_ROOT", dir);
    try {
      const { computeCarePr } = await import("@/modules/pr-care/lib/pending");
      const pr = computeCarePr(rawPr({ mergeable: "CONFLICTING" }), careState(), AUTHOR, NOW);
      const file = path.join(dir, "resultados", "jusfy-lawsuit-front-256.json");
      const probe = async () => true;
      const calls: Array<{ command: string; args: string[]; cwd?: string }> = [];

      const done = await runCareAgent(
        { pr, agentId: "kiro", model: "claude-sonnet-5-5", card: null },
        {
          probe,
          run: async (command, args, options) => {
            calls.push({ command, args, cwd: options?.cwd });
            await fs.writeFile(file, JSON.stringify({ conflito: "resolvido", resumo: "merge feito", empurrou: true }));
            return { stdout: "", stderr: "", code: 0 };
          }
        }
      );
      expect(done).toEqual({
        ok: true,
        result: { key: pr.key, ...careAgentResultSchema.parse({ conflito: "resolvido", resumo: "merge feito", empurrou: true }) }
      });
      expect(calls[0]).toMatchObject({ command: "kiro-cli", cwd: dir });
      expect(calls[0].args.slice(0, 5)).toEqual(["chat", "--model", "claude-sonnet-5.5", "--no-interactive", "--trust-all-tools"]);

      const silent = await runCareAgent(
        { pr, agentId: "kiro", model: "m", card: null },
        { probe, run: async () => ({ stdout: "", stderr: "", code: 124 }) }
      );
      expect(silent).toEqual({ ok: false, error: "agente passou do tempo sem gravar o resultado" });
      expect(await runCareAgent({ pr, agentId: "kiro", model: "m", card: null }, { probe: async () => false })).toEqual({
        ok: false,
        error: "agente kiro não encontrado no PATH"
      });
    } finally {
      vi.unstubAllEnvs();
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});
