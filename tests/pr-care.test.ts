import { describe, expect, it } from "vitest";
import { careAgentArgs, careAgentResultSchema } from "@/modules/pr-care/lib/agent";
import { buildCareAgentPrompt } from "@/modules/pr-care/lib/agent-prompt";
import { careChannelPrRefs, careMergeMessage, isCareChannelDue, runCareChannel } from "@/modules/pr-care/lib/channel";
import { collectCarePr } from "@/modules/pr-care/lib/collect";
import { buildCareDm } from "@/modules/pr-care/lib/dm";
import {
  CARE_AGENT_PENDING,
  CARE_WAIT_DETAIL_MAX,
  careCitedPrKeys,
  careItemKind,
  careWaitDetail,
  type CareResult
} from "@/modules/pr-care/lib/domain";
import { planCareLanes } from "@/modules/pr-care/lib/lanes";
import { convertLegacyCareState } from "@/modules/pr-care/lib/legacy-import";
import { buildCareCollection, computeCarePr, needsReviewer, summarizeChecks } from "@/modules/pr-care/lib/pending";
import { applyCareRound, assignDecisionIds, markCareNotified, splitReopenedItems } from "@/modules/pr-care/lib/record";
import { careAgentChains, careRelatedWork } from "@/modules/pr-care/lib/round-service";
import { AUTHOR, NOW, careState, rawPr, thread } from "./pr-care-fixtures";

const decision = { id: "D1", what: "Eventos Segment", link: "https://github.com/x#issuecomment-1", proposal: "Sugiro (b)" };
const withDecision = (extra: object = {}) =>
  careState({
    "jusfy-lawsuit-front#256": {
      threads: {},
      conversation: {},
      laneSeen: "FT-6161|false",
      decisions: { items: [decision], since: "2026-12-15T12:30:25Z", remindedOn: "2026-12-15", lastId: 1 },
      ...extra
    }
  });
const comment = (id: number, author: string, text: string, version: string) => ({
  id: `conversa:${id}`,
  author,
  text,
  version,
  url: `https://github.com/jusfy/jusfy-lawsuit-front/pull/256#issuecomment-${id}`
});

describe("summarizeChecks", () => {
  it("counts by outcome and sorts the failures", () => {
    expect(
      summarizeChecks([
        { conclusion: "SUCCESS", name: "a" },
        { conclusion: "", status: "IN_PROGRESS", name: "b" },
        { state: "FAILURE", context: "z" },
        { conclusion: "cancelled", name: "c" },
        { conclusion: "SKIPPED" }
      ])
    ).toEqual({ ok: 2, failed: 2, pending: 1, failures: ["c", "z"] });
  });
});

describe("computeCarePr", () => {
  it("reads the owner's command only after the decisions opened and the routine has not seen it", () => {
    const raw = rawPr({
      conversation: [
        comment(1, AUTHOR, "aceito D1", "2026-12-15T12:00:00Z"),
        comment(2, "leocaldeirajusfy", "segue aberto", "2026-12-15T12:39:37Z"),
        comment(3, AUTHOR, "aceito D1 D7", "2026-12-15T13:26:24Z")
      ]
    });
    const pr = computeCarePr(raw, withDecision({ conversation: { "conversa:2": "2026-12-15T12:39:37Z" } }), AUTHOR, NOW);
    expect(pr.newConversation).toEqual(["conversa:3"]);
    expect(pr.commands).toEqual([
      { id: "D1", action: "accept", commentUrl: comment(3, "", "", "").url, known: true },
      { id: "D7", action: "accept", commentUrl: comment(3, "", "", "").url, known: false }
    ]);
    expect(pr.pending).toEqual(["decision", "comments"]);
    expect(pr.ready).toBe(false);
  });

  it("flags each kind of pending work once per head and only what a draft allows", () => {
    const messy = rawPr({
      mergeable: "CONFLICTING",
      review: "CHANGES_REQUESTED",
      checks: { ok: 0, failed: 1, pending: 0, failures: ["lint"] },
      assignees: [],
      threads: [thread()]
    });
    expect(computeCarePr(messy, careState(), AUTHOR, NOW).pending).toEqual([
      "lane", "comments", "conflict", "ci", "changes_requested", "hygiene"
    ]);
    expect(computeCarePr({ ...messy, draft: true }, careState(), AUTHOR, NOW).pending).toEqual(["lane", "comments", "conflict"]);

    const seen = careState({
      [messy.key]: {
        threads: { T1: 100 },
        conversation: {},
        laneSeen: "FT-6161|false",
        conflictSha: "sha1",
        ciSeen: { sha: "sha1", failures: ["lint"] },
        changesRequestedSha: "sha1",
        hygieneSha: "sha1"
      }
    });
    expect(computeCarePr(messy, seen, AUTHOR, NOW).pending).toEqual(["hygiene"]);
    expect(computeCarePr({ ...messy, assignees: [AUTHOR] }, seen, AUTHOR, NOW).pending).toEqual([]);
    expect(computeCarePr({ ...messy, sha: "sha2" }, seen, AUTHOR, NOW).pending).toEqual([
      "conflict", "ci", "changes_requested", "hygiene"
    ]);
  });

  it("classifies by repo and epic lists, and tells a ready PR once per head", () => {
    expect(computeCarePr(rawPr({ ft: "FT-9" }), careState(), AUTHOR, NOW).pending).toContain("classify");
    expect(computeCarePr(rawPr({ ft: null, repo: "x" }), careState(), AUTHOR, NOW).pending).toEqual(["no_ft"]);
    expect(computeCarePr(rawPr({ ft: null, repo: "justracker-bots", review: "APPROVED" }), careState(), AUTHOR, NOW).context).toBe(
      "justracker"
    );

    const approved = rawPr({ review: "APPROVED" });
    const laneSeen = { threads: {}, conversation: {}, laneSeen: "FT-6161|false" };
    const first = computeCarePr(approved, careState({ [approved.key]: laneSeen }), AUTHOR, NOW);
    expect([first.ready, first.pending]).toEqual([true, ["notify_ready"]]);
    expect(computeCarePr(approved, careState({ [approved.key]: { ...laneSeen, readySha: "sha1" } }), AUTHOR, NOW).pending).toEqual([]);
    expect(computeCarePr({ ...approved, threads: [thread({ awaitsReply: false })] }, careState(), AUTHOR, NOW).ready).toBe(false);
  });

  it("reminds an open decision once a day from 9h", () => {
    const stale = withDecision({ decisions: { items: [decision], since: null, remindedOn: "2026-12-14", lastId: 1 } });
    expect(computeCarePr(rawPr(), stale, AUTHOR, NOW).pending).toEqual(["remind_decision"]);
    expect(computeCarePr(rawPr(), stale, AUTHOR, new Date("2026-12-15T11:59:00Z")).pending).toEqual([]);
    expect(computeCarePr(rawPr(), withDecision(), AUTHOR, NOW).pending).toEqual([]);
  });
});

describe("buildCareCollection", () => {
  it("lists closed PRs and falls back to the daily lane check", () => {
    const state = careState({ "old#1": { threads: {}, conversation: {} }, "gone#2": { threads: {}, conversation: {}, closed: true } });
    const quiet = rawPr({ review: "APPROVED" });
    state.prs[quiet.key] = { threads: {}, conversation: {}, laneSeen: "FT-6161|false", readySha: "sha1" };
    const collection = buildCareCollection([quiet], state, AUTHOR, NOW);
    expect(collection).toMatchObject({ attention: ["lane_daily"], closed: ["old#1"], laneDaily: true });
    expect(buildCareCollection([quiet], careState(state.prs, { laneDay: "2026-12-15" }), AUTHOR, NOW).attention).toEqual([]);
  });

  it("does not mass-close tracked PRs when careSlugs is empty", () => {
    const state = careState({
      "jusfy-lawsuit#622": { threads: {}, conversation: {} },
      "jusfy-front#4073": { threads: {}, conversation: {} }
    });
    const collection = buildCareCollection([], state, AUTHOR, NOW, []);
    expect(collection.closed).toEqual([]);
    expect(collection.prs).toEqual([]);
  });

  it("only closes missing PRs whose repo is care-enabled", () => {
    const state = careState({
      "jusfy-lawsuit#622": { threads: {}, conversation: {} },
      "jusfy-front#4073": { threads: {}, conversation: {} },
      "other-repo#1": { threads: {}, conversation: {} }
    });
    const open = rawPr({ repo: "jusfy-lawsuit", number: 555 });
    const collection = buildCareCollection([open], state, AUTHOR, NOW, ["jusfy/jusfy-lawsuit"]);
    expect(collection.closed).toEqual(["jusfy-lawsuit#622"]);
  });
});

describe("assignDecisionIds", () => {
  it("keeps IDs, reuses the ID of a repeated item and never reuses a number", () => {
    const items = assignDecisionIds(
      [{ what: "Eventos Segment", link: decision.link }, { id: "d2", what: "b" }, { what: "novo" }],
      [decision],
      5
    );
    expect(items.map((item) => item.id)).toEqual(["D1", "D2", "D6"]);
  });
});

describe("applyCareRound", () => {
  const result = (extra: Partial<CareResult>): CareResult => ({
    key: "jusfy-lawsuit-front#256", threads: {}, commits: [], pushed: false, waiting: "", summary: "feito", ...extra
  });

  it("records only PRs with a result and what the result covered", () => {
    const raw = rawPr({
      ft: "FT-9",
      mergeable: "CONFLICTING",
      threads: [thread(), thread({ id: "T2", lastId: 200 })],
      conversation: [comment(5, "leocaldeirajusfy", "oi", "v1")]
    });
    const other = rawPr({ number: 300, mergeable: "CONFLICTING" });
    const state = careState({ "old#1": { threads: {}, conversation: {} } });
    const collection = buildCareCollection([raw, other], state, AUTHOR, NOW);
    const next = applyCareRound({
      state,
      collection,
      lanesChecked: true,
      now: NOW,
      results: new Map([
        [raw.key, result({ inEpic: false, threads: { T1: "resolvida", "conversa:5": "respondida" }, needsYou: [{ what: "decide" }] })]
      ])
    });
    expect(next.prs[raw.key]).toMatchObject({
      sha: "sha1",
      threads: { T1: 100 },
      conversation: { "conversa:5": "v1" },
      conflictSha: "sha1",
      laneSeen: "FT-9|false",
      last: "feito",
      decisions: { items: [{ id: "D1", what: "decide" }], since: "2026-12-15T13:30:00Z", remindedOn: "2026-12-15", lastId: 1 }
    });
    expect(next.global).toMatchObject({ outsideFts: ["FT-9"], laneDay: "2026-12-15" });
    expect(next.prs[other.key]).toEqual({
      threads: {},
      conversation: {},
      url: other.url,
      ft: other.ft,
      laneSeen: "FT-6161|false"
    });
    expect(next.prs["old#1"].closed).toBe(true);
    expect(next.prs["old#1"].closedAt).toBe(NOW.toISOString());
    expect(state.prs["old#1"].closed).toBeUndefined();
  });

  it("skips laneDay stamp when stampLaneDay is false", () => {
    const collection = buildCareCollection([], careState(), AUTHOR, NOW);
    expect(collection.laneDaily).toBe(true);
    const next = applyCareRound({
      state: careState(),
      collection,
      results: new Map(),
      lanesChecked: true,
      stampLaneDay: false,
      now: NOW
    });
    expect(next.global.laneDay).toBeNull();
  });

  it("keeps the decision clock, clears on an empty list and leaves lanes for a failed Jira read", () => {
    const raw = rawPr();
    const state = withDecision({ laneSeen: undefined });
    const collection = buildCareCollection([raw], state, AUTHOR, NOW);
    const run = (needsYou: CareResult["needsYou"]) =>
      applyCareRound({ state, collection, lanesChecked: false, now: NOW, results: new Map([[raw.key, result({ needsYou })]]) });

    const kept = run([{ id: "D1", what: "Eventos Segment" }, { what: "outro" }]);
    expect(kept.prs[raw.key].decisions).toMatchObject({ since: "2026-12-15T12:30:25Z", lastId: 2 });
    expect(kept.prs[raw.key].decisions?.items.map((item) => item.id)).toEqual(["D1", "D2"]);
    expect(kept.prs[raw.key].laneSeen).toBeUndefined();
    expect(kept.global.laneDay).toBeNull();
    expect(run([]).prs[raw.key].decisions).toBeUndefined();
    expect(run(undefined).prs[raw.key].decisions?.items).toEqual([decision]);
  });

  it("remembers a decision the owner took and never gives its number to another subject", () => {
    const raw = rawPr({ conversation: [comment(3, AUTHOR, "aceito D1", "2026-12-15T13:26:24Z")] });
    const state = withDecision();
    const decided = applyCareRound({
      state,
      collection: buildCareCollection([raw], state, AUTHOR, NOW),
      lanesChecked: false,
      now: NOW,
      results: new Map([[raw.key, result({ threads: { "conversa:3": "resolvida" }, needsYou: [] })]])
    });
    expect(decided.prs[raw.key]).toMatchObject({
      lastDecisionId: 1,
      settled: [{ id: "D1", action: "accept", what: "Eventos Segment", link: decision.link, commentUrl: comment(3, "", "", "").url, at: "2026-12-15T13:30:00Z" }]
    });

    const later = applyCareRound({
      state: decided,
      collection: buildCareCollection([raw], decided, AUTHOR, NOW),
      lanesChecked: false,
      now: NOW,
      results: new Map([[raw.key, result({ needsYou: [{ what: "outro assunto" }] })]])
    });
    expect(later.prs[raw.key].decisions).toMatchObject({ items: [{ id: "D2" }], lastId: 2 });
  });

  it("does not reopen a settled subject in a round where nobody said anything new", () => {
    const review = comment(2, "leocaldeirajusfy", "🔴 sem evento Segment", "2026-12-15T13:00:00Z");
    const settled = [{ id: "D1", action: "accept" as const, what: "Eventos", commentUrl: "u", at: "2026-12-15T13:10:00Z" }];
    const seen = { threads: {}, conversation: { "conversa:2": review.version }, settled, lastDecisionId: 1 };
    const raw = rawPr({ mergeable: "CONFLICTING", conversation: [review] });
    const reopen = { what: "🔴 do Leo segue bloqueando", link: review.url };
    const conflict = { what: "Conflito em migration", link: raw.url };
    const split = (pr: typeof raw, prState: object = seen) =>
      splitReopenedItems(computeCarePr(pr, careState({ [raw.key]: { ...seen, ...prState } }), AUTHOR, NOW), result({ needsYou: [reopen, conflict] }));

    expect(split(raw).reopened).toEqual([reopen]);
    expect(split(raw).result.needsYou).toEqual([conflict]);

    const insisted = { ...review, version: "2026-12-15T13:20:00Z" };
    expect(split({ ...raw, conversation: [insisted] }).reopened).toEqual([]);
    expect(split(raw, { settled: undefined }).reopened).toEqual([]);
    expect(split(raw, { decisions: { items: [{ id: "D2", ...reopen }], since: null, remindedOn: null, lastId: 2 } }).reopened).toEqual([]);
  });

  it("marks the reminder and the ready notice only after the DM", () => {
    const ready = rawPr({ number: 1, review: "APPROVED" });
    const waiting = rawPr();
    const state = withDecision({ decisions: { items: [decision], since: null, remindedOn: "2026-12-14", lastId: 1 } });
    const collection = buildCareCollection([ready, waiting], state, AUTHOR, NOW);
    const applied = applyCareRound({ state, collection, results: new Map(), lanesChecked: false, now: NOW });
    expect(applied.prs[waiting.key].decisions?.remindedOn).toBe("2026-12-14");
    const notified = markCareNotified(applied, collection, NOW);
    expect(notified.prs[waiting.key].decisions?.remindedOn).toBe("2026-12-15");
    expect(notified.prs[ready.key].readySha).toBe("sha1");
  });
});

describe("planCareLanes", () => {
  it("moves forward only, and warns about untouchable, unknown, missing and orphan cards", () => {
    const pr = (ft: string, draft: boolean, number: number) => ({ key: `r#${number}`, url: `u${number}`, draft, ft });
    const plan = planCareLanes(
      [pr("FT-1", true, 1), pr("FT-1", false, 2), pr("FT-2", true, 3), pr("FT-3", false, 4), pr("FT-4", false, 5), pr("FT-5", false, 6), pr("FT-6", false, 7), pr("FT-7", true, 8)],
      [
        { key: "FT-1", status: "Backlog", summary: "um" },
        { key: "FT-2", status: "Executando", summary: "" },
        { key: "FT-3", status: "Review/Deploy", summary: "" },
        { key: "FT-4", status: "BLOCK", summary: "" },
        { key: "FT-5", status: "Estranha", summary: "" },
        { key: "FT-7", status: "TO-DO", summary: "" },
        { key: "FT-8", status: "Revisar", summary: "órfão", mine: true },
        { key: "FT-9", status: "Revisar", summary: "de outro" }
      ]
    );
    expect(plan.moves.map((move) => [move.ft, move.from, move.to])).toEqual([
      ["FT-1", "Backlog", "Revisar"],
      ["FT-7", "TO-DO", "Executando"]
    ]);
    expect(plan.moves[0].prs).toEqual([
      { pr: "r#1", url: "u1", draft: true },
      { pr: "r#2", url: "u2", draft: false }
    ]);
    expect(plan.warnings.map((warning) => [warning.ft, warning.reason])).toEqual([
      ["FT-4", "card em BLOCK com PR aberto; não mexo"],
      ["FT-5", "raia Estranha fora do fluxo conhecido; não mexo"],
      ["FT-6", "card não encontrado no Jira"],
      ["FT-8", "em Revisar sem PR aberto (não achei PR aberto nem mergeado)"]
    ]);
  });

  it("moves orphan mine cards to Finalizado when merged evidence exists", () => {
    const merged = [{ pr: "repo#9", url: "https://github.com/jusfy/repo/pull/9", draft: false }];
    const plan = planCareLanes(
      [],
      [
        { key: "FT-10", status: "Executando", summary: "feito", mine: true },
        { key: "FT-11", status: "Revisar", summary: "feito", mine: true },
        { key: "FT-12", status: "Revisar", summary: "fechado", mine: true }
      ],
      new Map([
        ["FT-10", { merged, closedUnmerged: [] }],
        ["FT-11", { merged, closedUnmerged: [] }],
        ["FT-12", { merged: [], closedUnmerged: [{ pr: "repo#8", url: "https://u/8", draft: false }] }]
      ])
    );
    expect(plan.moves.map((move) => [move.ft, move.from, move.to, move.prs])).toEqual([
      ["FT-10", "Executando", "Finalizado", merged],
      ["FT-11", "Revisar", "Finalizado", merged]
    ]);
    expect(plan.warnings.map((warning) => [warning.ft, warning.reason])).toEqual([
      ["FT-12", "em Revisar sem PR aberto (achei PR fechado sem merge: repo#8)"]
    ]);
  });
});

describe("merge channel", () => {
  const message = (ts: string, text: string, extra: object = {}) => ({
    ts, user: "U1", text, reactions: [], threadTs: ts, replyCount: 0, permalink: `https://slack/p${ts}`, ...extra
  });

  it("extracts PR refs and words the notice", () => {
    expect(
      careChannelPrRefs({
        text: "<https://github.com/jusfy/jusfy-backend/pull/3725|PR> e https://github.com/jusfy/jusfy-backend/pull/3725#pullrequestreview-1",
        replies: [{ ts: "2", user: null, text: "https://github.com/jusfy/lilsuit/pull/9 https://github.com/outra/x/pull/1" }]
      })
    ).toEqual(["jusfy-backend#3725", "lilsuit#9"]);
    expect(careMergeMessage([{ ref: "a#1", day: "15-12-2026" }])).toBe("Mergeada em 15-12-2026");
    expect(careMergeMessage([{ ref: "a#1", day: "15-12-2026" }, { ref: "b#2", day: "15-12-2026" }])).toBe(
      "Mergeadas em 15-12-2026 (a#1 e b#2)"
    );
    expect(careMergeMessage([{ ref: "a#1", day: "14-12-2026" }, { ref: "b#2", day: "15-12-2026" }])).toBe(
      "a#1 mergeada em 14-12-2026 e b#2 mergeada em 15-12-2026"
    );
  });

  it("answers fully merged threads once and only reports partial ones", async () => {
    const link = (repo: string, n: number) => `https://github.com/jusfy/${repo}/pull/${n}`;
    const replies: Array<{ threadTs: string; text: string }> = [];
    const reactions: string[] = [];
    const states: Record<string, { state: string; mergedAt: Date | null }> = {
      "a#1": { state: "MERGED", mergedAt: new Date("2026-12-15T02:00:00Z") },
      "b#2": { state: "OPEN", mergedAt: null },
      "c#3": { state: "CLOSED", mergedAt: null }
    };
    const ran = await runCareChannel({ marked: ["9"], tracked: [], lastReadAt: 0 }, NOW, {
      read: async () => ({
        channel: "C", oldest: "0", includeThreads: true, truncated: false, messageCount: 6,
        messages: [
          message("1", `${link("a", 1)} ${link("c", 3)}`),
          message("2", `${link("a", 1)} ${link("b", 2)}`),
          message("3", link("a", 1), { reactions: [{ name: "rocket", count: 1 }] }),
          message("4", link("a", 1), { replies: [{ ts: "4.1", user: null, text: "Mergeada em 14-12-2026" }] }),
          message("5", "sem PR"),
          message("9", link("a", 1))
        ]
      }),
      reply: async (input) => {
        replies.push({ threadTs: input.threadTs, text: input.text });
        return { ok: true, channel: "C", ts: "x", permalink: null };
      },
      react: async (input) => {
        reactions.push(input.timestamp);
        return { ok: true, channel: "C", timestamp: input.timestamp, name: "rocket", added: true, alreadyReacted: false };
      },
      mergeState: async (ref) => states[ref],
      threadReplies: async () => []
    });
    expect(replies).toEqual([{ threadTs: "1", text: "Mergeada em 14-12-2026" }]);
    expect(reactions).toEqual(["1", "4"]);
    expect(ran.outcome).toEqual({
      marked: [{ ts: "1", permalink: "https://slack/p1", prs: ["a#1"] }],
      partial: [{ ts: "2", permalink: "https://slack/p2", open: ["b#2"] }]
    });
    expect(ran.state).toEqual({ marked: ["1", "4", "9"], tracked: ["b#2"], lastReadAt: Math.floor(NOW.getTime() / 1000) });
  });

  it("does not post Mergeada when a re-read already sees one", async () => {
    const link = (repo: string, n: number) => `https://github.com/jusfy/${repo}/pull/${n}`;
    const replies: string[] = [];
    const ran = await runCareChannel({ marked: [], tracked: [], lastReadAt: 0 }, NOW, {
      read: async () => ({
        channel: "C", oldest: "0", includeThreads: true, truncated: false, messageCount: 1,
        messages: [message("1", link("a", 1))]
      }),
      reply: async (input) => {
        replies.push(input.text);
        return { ok: true, channel: "C", ts: "x", permalink: null };
      },
      react: async () => ({ ok: true, channel: "C", timestamp: "1", name: "rocket", added: true, alreadyReacted: false }),
      mergeState: async () => ({ state: "MERGED", mergedAt: new Date("2026-12-15T02:00:00Z") }),
      threadReplies: async () => [{ text: "Mergeada em 15-12-2026" }]
    });
    expect(replies).toEqual([]);
    expect(ran.outcome.marked).toEqual([]);
    expect(ran.state.marked).toEqual(["1"]);
  });

  it("is due after 30 minutes or when a followed PR merged", async () => {
    const recent = { marked: [], tracked: ["a#1"], lastReadAt: Math.floor(NOW.getTime() / 1000) - 60 };
    const mergeState = (state: string) => async () => ({ state, mergedAt: null });
    expect(await isCareChannelDue(recent, NOW, { mergeState: mergeState("OPEN") })).toBe(false);
    expect(await isCareChannelDue(recent, NOW, { mergeState: mergeState("MERGED") })).toBe(true);
    expect(await isCareChannelDue({ ...recent, lastReadAt: recent.lastReadAt - 1800 }, NOW, { mergeState: mergeState("OPEN") })).toBe(true);
  });
});

describe("careItemKind", () => {
  it("treats missing flags and decisao as decision, manual and wait as their kinds", () => {
    expect(careItemKind({})).toBe("decision");
    expect(careItemKind({ manual: false, wait: false })).toBe("decision");
    expect(careItemKind({ manual: true })).toBe("manual");
    expect(careItemKind({ wait: true })).toBe("wait");
    expect(careItemKind({ wait: true, manual: true })).toBe("wait");
  });
});

describe("careWaitDetail and cited PRs", () => {
  it("prefers task and truncates long what", () => {
    expect(careWaitDetail({ task: "esperar lawsuit#622", what: "x".repeat(900) })).toBe("esperar lawsuit#622");
    const long = "x".repeat(900);
    const detail = careWaitDetail({ what: long });
    expect(detail.length).toBeLessThanOrEqual(CARE_WAIT_DETAIL_MAX);
    expect(detail.endsWith("…")).toBe(true);
    expect(detail).not.toContain("x".repeat(200));
  });

  it("extracts repo#n citations", () => {
    expect(careCitedPrKeys("depende do jusfy-lawsuit#622 e do jusfy/backend#1")).toEqual([
      "jusfy-lawsuit#622",
      "backend#1"
    ]);
  });
});

describe("recheck_wait", () => {
  it("schedules a daily wait recheck that calls the agent, not every round", () => {
    expect(CARE_AGENT_PENDING).toContain("recheck_wait");
    const waitItem = {
      id: "D1",
      what: "depende do Leo",
      task: "esperar review do Leo",
      wait: true as const
    };
    const due = withDecision({
      decisions: {
        items: [waitItem],
        since: null,
        remindedOn: "2026-12-15",
        waitCheckedOn: "2026-12-14",
        lastId: 1
      },
      laneSeen: "FT-6161|false"
    });
    expect(computeCarePr(rawPr(), due, AUTHOR, NOW).pending).toContain("recheck_wait");

    const doneToday = withDecision({
      decisions: {
        items: [waitItem],
        since: null,
        remindedOn: "2026-12-15",
        waitCheckedOn: "2026-12-15",
        lastId: 1
      },
      laneSeen: "FT-6161|false"
    });
    expect(computeCarePr(rawPr(), doneToday, AUTHOR, NOW).pending).not.toContain("recheck_wait");
  });

  it("rechecks wait when a cited PR closes this round", () => {
    const state = careState({
      "jusfy-backend#3906": {
        threads: {},
        conversation: {},
        laneSeen: "FT-6161|false",
        decisions: {
          items: [
            {
              id: "D1",
              what: "x".repeat(900),
              task: "esperar jusfy-lawsuit#622 subir em prd e review do Leo",
              wait: true
            }
          ],
          since: null,
          remindedOn: "2026-12-15",
          waitCheckedOn: "2026-12-15",
          lastId: 1
        }
      },
      "jusfy-lawsuit#622": { threads: {}, conversation: {} }
    });
    const collection = buildCareCollection(
      [rawPr({ repo: "jusfy-backend", number: 3906 })],
      state,
      AUTHOR,
      NOW
    );
    expect(collection.closed).toContain("jusfy-lawsuit#622");
    expect(collection.prs[0]?.pending).toContain("recheck_wait");
  });
});

describe("buildCareDm", () => {
  const base = { lanes: null, laneDaily: false, channel: null, notes: [], baseUrl: "http://localhost:3847", now: NOW };

  it("DM only decision", () => {
    const state = withDecision();
    const prs = buildCareCollection([rawPr()], state, AUTHOR, NOW).prs;
    const dm = buildCareDm({ ...base, prs, before: careState(), after: state, results: new Map() });
    expect(dm.main.buttons).toEqual([
      { text: "Decidir jusfy-lawsuit-front#256 (1)", url: "http://localhost:3847/prs/decisoes?repo=jusfy-lawsuit-front&pr=256&ids=D1" }
    ]);
    expect(dm.main.text).toContain("1 decisão(ões) nova(s)");
    expect(dm.main.text).toContain("1 decisão");
    expect(dm.main.text).toContain("use o botão Decidir");
    expect(dm.thread).toEqual([]);
  });

  it("DM only manual", () => {
    const after = withDecision({
      decisions: {
        items: [{ id: "D1", what: "stg", task: "validar em stg a renovação da visibilidade", manual: true }],
        since: "2026-12-15T12:30:25Z",
        remindedOn: "2026-12-15",
        lastId: 1
      }
    });
    const prs = buildCareCollection([rawPr()], after, AUTHOR, NOW).prs;
    const dm = buildCareDm({ ...base, prs, before: careState(), after, results: new Map() });
    expect(dm.main.buttons).toEqual([
      { text: "Fazer jusfy-lawsuit-front#256 (1)", url: "http://localhost:3847/prs/decisoes?repo=jusfy-lawsuit-front&pr=256&ids=D1" }
    ]);
    expect(dm.main.text).toContain("validar em stg a renovação da visibilidade");
    expect(dm.main.text).not.toContain("Decidir");
    expect(dm.thread).toEqual([]);
  });

  it("DM only wait", () => {
    const after = withDecision({
      decisions: {
        items: [
          {
            id: "D1",
            what: "depende do jusfy-lawsuit#622 subir em prd e de novo review do Leo",
            task: "esperar jusfy-lawsuit#622 subir em prd e review do Leo",
            wait: true
          }
        ],
        since: "2026-12-15T12:30:25Z",
        remindedOn: "2026-12-15",
        lastId: 1
      }
    });
    const prs = buildCareCollection([rawPr()], after, AUTHOR, NOW).prs;
    const dm = buildCareDm({ ...base, prs, before: careState(), after, results: new Map() });
    expect(dm.main.buttons).toEqual([]);
    expect(dm.main.text).toContain("Esperando outra pessoa");
    expect(dm.main.text).toContain("esperar jusfy-lawsuit#622 subir em prd e review do Leo");
    expect(dm.thread).toEqual([]);
  });

  it("DM truncates long wait what without task", () => {
    const long = `Contexto longo ${"x".repeat(900)} jusfy-lawsuit#622`;
    const state = withDecision({
      decisions: {
        items: [{ id: "D1", what: long, wait: true }],
        since: "2026-12-15T12:30:25Z",
        remindedOn: "2026-12-15",
        waitCheckedOn: "2026-12-15",
        lastId: 1
      }
    });
    const prs = buildCareCollection([rawPr()], state, AUTHOR, NOW).prs;
    const dm = buildCareDm({ ...base, prs, before: state, after: state, results: new Map() });
    expect(dm.changed).toBe(false);
    expect(dm.main.text).toContain("**Esperando**");
    expect(dm.main.text).toContain("…");
    expect(dm.main.text).not.toContain("x".repeat(200));
    expect(dm.thread).toEqual([]);
  });

  it("DM mixed kinds", () => {
    const after = withDecision({
      decisions: {
        items: [
          { id: "D1", what: "contrato", proposal: "Sugiro (a)" },
          { id: "D2", what: "stg", task: "validar em stg", manual: true },
          { id: "D3", what: "falta o Leo", wait: true }
        ],
        since: "2026-12-15T12:30:25Z",
        remindedOn: "2026-12-15",
        lastId: 3
      }
    });
    const prs = buildCareCollection([rawPr()], after, AUTHOR, NOW).prs;
    const dm = buildCareDm({ ...base, prs, before: careState(), after, results: new Map() });
    expect(dm.main.buttons).toEqual([
      { text: "Decidir jusfy-lawsuit-front#256 (1)", url: "http://localhost:3847/prs/decisoes?repo=jusfy-lawsuit-front&pr=256&ids=D1" },
      { text: "Fazer jusfy-lawsuit-front#256 (1)", url: "http://localhost:3847/prs/decisoes?repo=jusfy-lawsuit-front&pr=256&ids=D2" }
    ]);
    expect(dm.main.text).toContain("1 decisão(ões) nova(s)");
    expect(dm.main.text).toContain("validar em stg");
    expect(dm.main.text).toContain("falta o Leo");
    expect(dm.main.text).toMatch(/1 decisão, 1 ação/);
    expect(dm.main.text).toContain("use o botão Decidir/Fazer");
    expect(dm.thread).toEqual([]);
  });

  it("DM unchanged with manuals", () => {
    const state = withDecision({
      decisions: {
        items: [
          { id: "D1", what: "stg", task: "validar em stg a renovação da visibilidade", manual: true },
          { id: "D2", what: "sre", task: "pedir ao SRE a permissão sqs:GetQueueAttributes nas DLQs", manual: true }
        ],
        since: "2026-12-15T12:30:25Z",
        remindedOn: "2026-12-15",
        lastId: 2
      }
    });
    const prs = buildCareCollection([rawPr()], state, AUTHOR, NOW).prs;
    const dm = buildCareDm({ ...base, prs, before: state, after: state, results: new Map() });
    expect(dm.changed).toBe(false);
    expect(dm.main.text).toContain("_sem mudança desde a última rodada_");
    expect(dm.main.text).toContain("**Ação sua**");
    expect(dm.main.text).toContain("validar em stg a renovação da visibilidade");
    expect(dm.main.text).toContain("pedir ao SRE a permissão sqs:GetQueueAttributes nas DLQs");
    expect(dm.main.buttons).toEqual([
      { text: "Fazer jusfy-lawsuit-front#256 (2)", url: "http://localhost:3847/prs/decisoes?repo=jusfy-lawsuit-front&pr=256&ids=D1,D2" }
    ]);
    expect(dm.thread).toEqual([]);
  });

  it("DM decision copy counts", () => {
    const after = withDecision({
      decisions: {
        items: [
          { id: "D1", what: "a", proposal: "x" },
          { id: "D2", what: "b", task: "fazer b", manual: true }
        ],
        since: "2026-12-10T12:00:00Z",
        remindedOn: "2026-12-14",
        lastId: 2
      }
    });
    const before = withDecision({
      decisions: {
        items: [
          { id: "D1", what: "a", proposal: "x" },
          { id: "D2", what: "b", task: "fazer b", manual: true }
        ],
        since: "2026-12-10T12:00:00Z",
        remindedOn: "2026-12-14",
        lastId: 2
      }
    });
    const prs = buildCareCollection([rawPr()], after, AUTHOR, NOW).prs;
    const dm = buildCareDm({ ...base, prs, before, after, results: new Map() });
    expect(dm.main.text).toContain("Esperando sua decisão");
    expect(dm.main.text).toContain("Ação sua");
    expect(dm.main.text).not.toContain("decisão(ões) nova(s)");
    expect(dm.main.text).toMatch(/1 decisão, 1 ação/);
    expect(dm.thread).toEqual([]);
  });

  it("sends one line with the decide buttons when nothing changed", () => {
    const state = withDecision();
    const prs = buildCareCollection([rawPr()], state, AUTHOR, NOW).prs;
    const dm = buildCareDm({ ...base, prs, before: state, after: state, results: new Map() });
    expect(dm.changed).toBe(false);
    expect(dm.main.text).toBe("**Seus PRs** · 15/12 10:30 · _sem mudança desde a última rodada_");
    expect(dm.main.buttons).toEqual([
      { text: "Decidir jusfy-lawsuit-front#256 (1)", url: "http://localhost:3847/prs/decisoes?repo=jusfy-lawsuit-front&pr=256&ids=D1" }
    ]);
    expect(dm.thread).toEqual([]);
  });

  it("builds the table with Decidir buttons and the extra blocks, without decision thread dumps", () => {
    const fixedPr = rawPr({ threads: [thread({ awaitsReply: false })] });
    const readyPr = rawPr({ number: 1, review: "APPROVED" });
    const draftPr = rawPr({ number: 2, draft: true, repo: "justracker-bots", ft: null });
    const waitingPr = rawPr({ number: 3, checks: { ok: 0, failed: 1, pending: 0, failures: ["lint|x"] }, requestedReviewers: [] });
    const before = careState();
    const collection = buildCareCollection([fixedPr, readyPr, draftPr, waitingPr], before, AUTHOR, NOW);
    const results = new Map<string, CareResult>([
      [
        fixedPr.key,
        {
          key: fixedPr.key, threads: {}, pushed: true, waiting: "", summary: "conflito resolvido",
          commits: [{ url: "https://github.com/c/1", description: "merge" }],
          needsYou: [{ what: "Muda | contrato", link: thread().url, proposal: "Sugiro (a)" }]
        }
      ]
    ]);
    const after = applyCareRound({ state: before, collection, results, lanesChecked: true, now: NOW });
    const dm = buildCareDm({
      ...base,
      prs: collection.prs,
      before,
      after,
      results,
      laneDaily: true,
      lanes: {
        moves: [{ ft: "FT-6161", from: "Backlog", to: "Revisar", summary: "", prs: [{ pr: fixedPr.key, url: fixedPr.url, draft: false }], ok: true }],
        warnings: [{ ft: "FT-8", prs: [], reason: "em Executando sem PR aberto (não achei PR aberto nem mergeado)" }]
      },
      channel: { marked: [{ ts: "1", permalink: "https://slack/p1", prs: ["a#1"] }], partial: [{ ts: "2", permalink: null, open: ["b#2"] }] },
      notes: ["agente falhou em x"]
    });

    expect(dm.changed).toBe(true);
    const lines = dm.main.text.split("\n");
    expect(lines.filter((line) => line.startsWith("| ") && !line.startsWith("| Situação")).map((line) => line.split(" | ")[0])).toEqual([
      "| ✅ Pronto para merge", "| 🙋 Precisa de você", "| 🔧 Consertei", "| 📝 Rascunho", "| 👀 Esperando outra pessoa"
    ]);
    expect(dm.main.text).toContain("| 🔧 Consertei | [jusfy-lawsuit-front#256](https://github.com/jusfy/jusfy-lawsuit-front/pull/256) | GDC | FT-6161 | conflito resolvido ([commit](https://github.com/c/1)) |");
    expect(dm.main.text).toContain("| JusTracker | — | draft;");
    expect(dm.main.text).toContain("CI com falha (lint\\|x); review");
    expect(dm.main.text).toContain("🙋 **1 decisão** — use o botão Decidir");
    expect(dm.main.text).toContain("- [FT-6161](https://jusfy.atlassian.net/browse/FT-6161) Backlog → Revisar · [jusfy-lawsuit-front#256]");
    expect(dm.main.text).toContain("- ⚠️ [FT-8](https://jusfy.atlassian.net/browse/FT-8) em Executando sem PR aberto (não achei PR aberto nem mergeado)");
    expect(dm.main.text).not.toContain("Comentários em aberto");
    expect(dm.main.text).not.toContain("Renomeia isso");
    expect(dm.main.text).toContain("🚀 **Avisei merge:** [thread](https://slack/p1) — a#1");
    expect(dm.main.text).toContain("⏸️ **Merge parcial:** thread — falta [b#2](https://github.com/jusfy/b/pull/2)");
    expect(dm.main.text).toContain("⚠️ agente falhou em x");
    expect(dm.main.buttons).toEqual([
      { text: "Decidir jusfy-lawsuit-front#256 (1)", url: "http://localhost:3847/prs/decisoes?repo=jusfy-lawsuit-front&pr=256&ids=D1" }
    ]);
    expect(dm.thread).toEqual([]);
  });

  it("puts Decidir/Fazer on the main message for manual items, without a thread dump", () => {
    const after = withDecision({
      decisions: { items: [{ ...decision, manual: true }], since: null, remindedOn: "2026-12-14", lastId: 1 }
    });
    const prs = buildCareCollection([rawPr()], after, AUTHOR, NOW).prs;
    const dm = buildCareDm({ ...base, prs, before: careState(), after, results: new Map() });
    expect(dm.main.buttons[0]?.text).toContain("Fazer");
    expect(dm.main.text).toContain("ação(ões) pra você");
    expect(dm.thread).toEqual([]);
  });

  it("repeats waiting decisions on the daily reminder and reports unknown commands", () => {
    const state = withDecision({ decisions: { items: [decision], since: "2026-12-10T12:00:00Z", remindedOn: "2026-12-14", lastId: 1 } });
    const raw = rawPr({ conversation: [comment(3, AUTHOR, "recuso D9", "2026-12-15T13:26:24Z")] });
    const prs = buildCareCollection([raw], state, AUTHOR, NOW).prs;
    const dm = buildCareDm({ ...base, prs, before: state, after: state, results: new Map() });
    expect(dm.main.text).toContain("| ⏳ Esperando sua decisão |");
    expect(dm.main.text).toContain("desde 10/12");
    expect(dm.main.text).toContain("botão Decidir");
    expect(dm.thread.map((reply) => reply.text)).toEqual([
      "Comando D9 não reconhecido em [jusfy-lawsuit-front#256](https://github.com/jusfy/jusfy-lawsuit-front/pull/256) ([comentário](https://github.com/jusfy/jusfy-lawsuit-front/pull/256#issuecomment-3))."
    ]);
  });

  it("counts a decision handled without a commit as a change", () => {
    const before = withDecision();
    const after = withDecision({ decisions: { items: [], since: null, remindedOn: null, lastId: 1 } });
    const prs = buildCareCollection([rawPr()], before, AUTHOR, NOW).prs;
    const result = { key: prs[0].key, threads: {}, commits: [], pushed: false, waiting: "", summary: "D1 aceito → card FT-7000" };
    const dm = buildCareDm({ ...base, prs, before, after, results: new Map([[prs[0].key, result]]) });
    expect(dm.changed).toBe(true);
    expect(dm.main.text).toContain("| 🔧 Tratei sua decisão |");
    expect(dm.main.text).toContain("D1: D1 aceito → card FT-7000");
  });

  it("keeps a long decision off the Slack thread and only exposes the Decidir button", () => {
    const long = { ...decision, what: "x".repeat(4500) };
    const state = withDecision({ decisions: { items: [long], since: null, remindedOn: "2026-12-14", lastId: 1 } });
    const prs = buildCareCollection([rawPr()], state, AUTHOR, NOW).prs;
    const dm = buildCareDm({ ...base, prs, before: careState(), after: state, results: new Map() });
    expect(dm.thread).toEqual([]);
    expect(dm.main.buttons).toEqual([
      { text: "Decidir jusfy-lawsuit-front#256 (1)", url: "http://localhost:3847/prs/decisoes?repo=jusfy-lawsuit-front&pr=256&ids=D1" }
    ]);
    expect(dm.main.text).not.toContain("x".repeat(200));
  });
});

describe("agent contract", () => {
  it("builds headless arguments per agent", () => {
    expect(careAgentArgs("kiro", "claude-sonnet-5-5", "P")).toEqual([
      "chat", "--model", "claude-sonnet-5.5", "--no-interactive", "--trust-all-tools", "P"
    ]);
    expect(careAgentArgs("claude", "claude-sonnet-5-5", "P")?.slice(0, 6)).toEqual([
      "-p", "P", "--model", "claude-sonnet-5-5", "--permission-mode", "auto"
    ]);
    expect(careAgentArgs("cursor-agent", "m", "P")).toBeNull();
  });

  it("reads the result file in the prompt's field names", () => {
    const parsed = careAgentResultSchema.parse({
      repo: "x", numero: 1, conflito: "resolvido", ci: "inventado", threads: { T1: "resolvida" },
      commits: [{ url: "https://c", descricao: "merge" }, { url: "" }], empurrou: true,
      precisa_de_voce: [
        { id: "d2", o_que: "a", link: "", proposta: null, fazer: "fechar o PR", tipo: "manual" },
        { id: "d3", o_que: "falta review", fazer: "esperar o Leo", tipo: "espera" },
        { id: "ruim", o_que: "b" }
      ],
      resumo: " ok "
    });
    expect(parsed).toEqual({
      conflict: "resolved", ci: undefined, threads: { T1: "resolvida" },
      commits: [{ url: "https://c", description: "merge" }], pushed: true,
      needsYou: [
        { id: "D2", what: "a", link: undefined, proposal: undefined, task: "fechar o PR", manual: true, wait: undefined },
        { id: "D3", what: "falta review", link: undefined, proposal: undefined, task: "esperar o Leo", manual: undefined, wait: true },
        { id: undefined, what: "b", link: undefined, proposal: undefined, task: undefined, manual: undefined, wait: undefined }
      ],
      waiting: "", summary: "ok"
    });
    expect(careAgentResultSchema.parse({}).needsYou).toBeUndefined();
    expect(careAgentResultSchema.safeParse({ precisa_de_voce: [{ o_que: "" }] }).success).toBe(false);
  });

  it("documents decisao manual espera", () => {
    const pr = computeCarePr(rawPr(), withDecision(), AUTHOR, NOW);
    const prompt = buildCareAgentPrompt({
      pr,
      card: null,
      paths: { reposRoot: "/r", workDir: "/w", resultFile: "/w/r.json", baseUrl: "http://app" }
    });
    expect(prompt).toContain("tipo\":\"decisao|manual|espera\"");
    expect(prompt).toContain("`espera`");
    expect(prompt).toContain("`manual`");
    expect(prompt).toContain("`decisao`");
    expect(prompt).toContain("reavaliar_espera");
    expect(prompt).toContain("`fazer` é obrigatório em todo item");
  });

  it("includes safe non-contract-changing improvements in mechanical scope while keeping contract changes in precisa_de_voce", () => {
    const pr = computeCarePr(rawPr(), withDecision(), AUTHOR, NOW);
    const prompt = buildCareAgentPrompt({
      pr,
      card: null,
      paths: { reposRoot: "/r", workDir: "/w", resultFile: "/w/r.json", baseUrl: "http://app" }
    });
    expect(prompt).toContain(".context/docs/*");
    expect(prompt).toContain("`error` → `warning`");
    expect(prompt).toContain("`IF EXISTS`");
    expect(prompt).toContain("BOM");
    expect(prompt).toContain("remoção de comentário/docstring explicativo");
    expect(prompt).toContain("Muda comportamento, contrato, migration, escopo do card, ordem de deploy");
  });

  it("wait or manual blocks ready", () => {
    const approved = rawPr({ review: "APPROVED" });
    const manualState = withDecision({
      decisions: {
        items: [{ id: "D1", what: "stg", task: "validar", manual: true }],
        since: null,
        remindedOn: null,
        lastId: 1
      },
      laneSeen: "FT-6161|false"
    });
    const waitState = withDecision({
      decisions: {
        items: [{ id: "D1", what: "falta Leo", wait: true }],
        since: null,
        remindedOn: null,
        lastId: 1
      },
      laneSeen: "FT-6161|false"
    });
    expect(computeCarePr(approved, manualState, AUTHOR, NOW).ready).toBe(false);
    expect(computeCarePr(approved, waitState, AUTHOR, NOW).ready).toBe(false);
  });

  it("gives the agent the PR, its paths and the context rules", () => {
    const pr = computeCarePr(rawPr({ mergeable: "CONFLICTING" }), withDecision(), AUTHOR, NOW);
    const prompt = buildCareAgentPrompt({
      pr,
      card: "Resumo do card",
      paths: { reposRoot: "/r", workDir: "/w", resultFile: "/w/resultados/jusfy-lawsuit-front-256.json", baseUrl: "http://app" }
    });
    expect(prompt).toContain("git -C /r/jusfy-lawsuit-front worktree add /w/jusfy-lawsuit-front-256 origin/feat/FT-6161-confronto");
    expect(prompt).toContain("**Gravar** `/w/resultados/jusfy-lawsuit-front-256.json`");
    expect(prompt).toContain("Contexto `gdc`");
    expect(prompt).toContain("**Nunca mergear**");
    expect(prompt).toContain("## Card FT-6161\n\nResumo do card");
    expect(prompt).toContain('"pendencias": [\n  "conflito"\n ]');
    expect(prompt).toContain('"o_que": "Eventos Segment"');
    expect(prompt).toContain(`curl -s -X POST http://app/api/prs/care/cards`);
    expect(prompt).toContain('"repo":"jusfy-lawsuit-front","pr":256,"ft":"FT-6161"');
    expect(prompt).toContain(`curl -s -X POST http://app/api/prs/care/jira-comment`);
    expect(prompt).toContain("D<n> aceito → comentário em FT-…");
    expect(prompt).toContain("abrir card ou comentar no card do PR pelo PR Flow no passo 5b");
    expect(prompt).toContain("mover card ou editar descrição no Jira");
  });

  it("shows the agent what was already said, decided and started elsewhere", () => {
    const parent = rawPr({
      history: [{ kind: "review", author: "leocaldeirajusfy", state: "APPROVED", text: "Liberado pelo FT-6213", at: "2026-12-15T13:20:00Z", url: "https://r/1" }]
    });
    const child = rawPr({ number: 258, ft: "FT-6213", base: parent.branch, branch: "feat/FT-6213", title: "FT-6213 eventos" });
    const state = careState({
      [parent.key]: { threads: {}, conversation: {}, settled: [{ id: "D1", action: "accept", what: "Abrir card", commentUrl: "u", at: "2026-12-15T13:10:00Z" }] }
    });
    const prs = buildCareCollection([parent, child], state, AUTHOR, NOW).prs;
    const related = careRelatedWork(prs[0], prs, [
      { prKey: parent.key, decisionId: "D1", jiraKey: "FT-6213", summary: "Eventos Segment" },
      { prKey: "outro#1", decisionId: "D1", jiraKey: "FT-1", summary: "x" }
    ]);
    expect(related).toEqual({
      cards: [{ ft: "FT-6213", decisionId: "D1", summary: "Eventos Segment", prs: [child.url] }],
      stacked: [{ url: child.url, title: "FT-6213 eventos", ft: "FT-6213" }]
    });
    const prompt = buildCareAgentPrompt({
      pr: prs[0], card: null, related, paths: { reposRoot: "/r", workDir: "/w", resultFile: "/w/x.json", baseUrl: "http://app" }
    });
    const input = JSON.parse(prompt.split("```json\n").at(-1)!.replace(/\n```$/, ""));
    expect(input.historico).toEqual([expect.objectContaining({ tipo: "review", estado: "APPROVED", texto: "Liberado pelo FT-6213" })]);
    expect(input.decididas).toEqual([expect.objectContaining({ id: "D1", acao: "aceito", o_que: "Abrir card" })]);
    expect(input.relacionados).toEqual({
      cards: [{ ft: "FT-6213", decisao: "D1", titulo: "Eventos Segment", prs: [child.url] }],
      prs_empilhados: [{ url: child.url, titulo: "FT-6213 eventos", ft: "FT-6213" }]
    });
  });

  it("chains stacked PRs base first and keeps the rest apart", () => {
    const pr = (number: number, branch: string, base: string, repo = "r") =>
      computeCarePr(rawPr({ repo, number, branch, base }), careState(), AUTHOR, NOW);
    const chains = careAgentChains([pr(3, "c", "b"), pr(1, "a", "main"), pr(2, "b", "a"), pr(4, "a", "main", "other")]);
    expect(chains.map((chain) => chain.map((item) => item.key))).toEqual([["r#1", "r#2", "r#3"], ["other#4"]]);
  });
});

describe("convertLegacyCareState", () => {
  it("maps the old skill's files", () => {
    const state = convertLegacyCareState(
      {
        fts_epico: ["FT-1"], fts_fora: ["FT-2"], raia_dia: "2026-12-15",
        prs: {
          "r#1": {
            threads: { T1: 100, bad: "x" }, conversa: { "conversa:7": "v" }, raia_visto: "FT-1|False", sha: "s",
            ci_visto: { sha: "s", falhas: ["lint"] }, conflito_sha: "s", pronto_sha: "s", ultima: "resumo", fechado: true,
            decisoes: { itens: [{ id: "d1", o_que: "a", proposta: "p", link: "l" }, { id: "x", o_que: "b" }, "lixo"], desde: "d", lembrado: "2026-12-15", ultimo_id: 4 }
          },
          "r#2": "lixo",
          "r#3": { decisoes: { itens: [] } }
        }
      },
      { marcadas: ["1"], acompanhados: ["a#1"], ultima_leitura: 5 }
    );
    expect(state.global).toEqual({
      epicFts: ["FT-1"], outsideFts: ["FT-2"], laneDay: "2026-12-15", channel: { marked: ["1"], tracked: ["a#1"], lastReadAt: 5 }
    });
    expect(state.prs["r#1"]).toEqual({
      sha: "s", threads: { T1: 100 }, conversation: { "conversa:7": "v" }, laneSeen: "FT-1|false",
      ciSeen: { sha: "s", failures: ["lint"] }, conflictSha: "s", readySha: "s", last: "resumo", closed: true,
      decisions: { items: [{ id: "D1", what: "a", proposal: "p", link: "l" }], since: "d", remindedOn: "2026-12-15", lastId: 4 }
    });
    expect(Object.keys(state.prs)).toEqual(["r#1", "r#3"]);
    expect(state.prs["r#3"].decisions).toBeUndefined();
    expect(convertLegacyCareState(null, null).prs).toEqual({});
  });
});

describe("stale review thread decision pruning", () => {
  it("prunes decisions linked to outdated or externally resolved threads even without an agent result", () => {
    const outdatedUrl = "https://github.com/jusfy/jusfy-lawsuit/pull/677#discussion_r4963357840";
    const resolvedUrl = "https://github.com/jusfy/jusfy-lawsuit/pull/677#discussion_r4963626846";
    const activeThreadUrl = "https://github.com/jusfy/jusfy-lawsuit/pull/677#discussion_r4966832275";
    const conversationUrl = "https://github.com/jusfy/jusfy-lawsuit/pull/677#issuecomment-7810836323";

    const raw = rawPr({
      repo: "jusfy-lawsuit",
      number: 677,
      threads: [
        {
          id: "T_OUTDATED",
          path: ".context/docs/prazos/FT-6431.md",
          line: 13,
          outdated: true,
          author: "coderabbitai",
          bot: true,
          text: "outdated comment",
          lastAuthor: "coderabbitai",
          lastId: 4963357840,
          lastText: "outdated comment",
          url: outdatedUrl,
          awaitsReply: true
        },
        {
          id: "T_ACTIVE",
          path: "src/apps/prazos/resumo.py",
          line: 345,
          outdated: false,
          author: "coderabbitai",
          bot: true,
          text: "active comment",
          lastAuthor: "coderabbitai",
          lastId: 4966832275,
          lastText: "active comment",
          url: activeThreadUrl,
          awaitsReply: true
        }
      ],
      staleThreadUrls: [resolvedUrl]
    });

    const state = careState({
      "jusfy-lawsuit#677": {
        threads: { T_OUTDATED: 4963357840, T_ACTIVE: 4966832275 },
        conversation: {},
        applying: { ids: ["D5", "D6"], startedAt: NOW.toISOString(), source: "decision" },
        decisions: {
          items: [
            { id: "D4", what: "Checklist em prd", link: conversationUrl, manual: true },
            { id: "D5", what: "CodeRabbit outdated", link: outdatedUrl },
            { id: "D6", what: "Thread resolvida fora do fluxo", link: resolvedUrl },
            { id: "D9", what: "Thread ainda ativa", link: activeThreadUrl }
          ],
          since: "2026-12-17T13:00:00Z",
          remindedOn: "2026-12-17",
          lastId: 9
        }
      }
    });

    const collection = buildCareCollection([raw], state, AUTHOR, NOW);
    const pr = collection.prs[0];
    expect(pr.decisions.map((item) => item.id)).toEqual(["D4", "D9"]);
    expect(pr.prunedDecisionIds).toEqual(["D5", "D6"]);

    const next = applyCareRound({
      state,
      collection,
      results: new Map(),
      lanesChecked: false,
      now: NOW
    });
    expect(next.prs["jusfy-lawsuit#677"].decisions?.items.map((item) => item.id)).toEqual(["D4", "D9"]);
    expect(next.prs["jusfy-lawsuit#677"].applying).toBeUndefined();
  });

  it("removes decisions block when all items are pruned and filters stale threads from agent needsYou", () => {
    const outdatedUrl = "https://github.com/jusfy/jusfy-lawsuit/pull/677#discussion_r4963357840";
    const raw = rawPr({
      repo: "jusfy-lawsuit",
      number: 677,
      staleThreadUrls: [outdatedUrl]
    });
    const state = careState({
      "jusfy-lawsuit#677": {
        threads: {},
        conversation: {},
        decisions: {
          items: [{ id: "D5", what: "CodeRabbit outdated", link: outdatedUrl }],
          since: "2026-12-17T13:00:00Z",
          remindedOn: "2026-12-17",
          lastId: 5
        }
      }
    });

    const collection = buildCareCollection([raw], state, AUTHOR, NOW);
    expect(collection.prs[0].decisions).toEqual([]);
    expect(collection.prs[0].prunedDecisionIds).toEqual(["D5"]);

    const withoutAgent = applyCareRound({
      state,
      collection,
      results: new Map(),
      lanesChecked: false,
      now: NOW
    });
    expect(withoutAgent.prs["jusfy-lawsuit#677"].decisions).toBeUndefined();

    const withAgent = applyCareRound({
      state,
      collection,
      results: new Map([
        [
          "jusfy-lawsuit#677",
          {
            key: "jusfy-lawsuit#677",
            threads: {},
            commits: [],
            pushed: false,
            needsYou: [{ what: "Re-emitted outdated item", link: outdatedUrl }],
            waiting: "",
            summary: "ok"
          }
        ]
      ]),
      lanesChecked: false,
      now: NOW
    });
    expect(withAgent.prs["jusfy-lawsuit#677"].decisions).toBeUndefined();
  });
});

describe("collectCarePr review body comments", () => {
  it("treats non-empty reviewer COMMENTED reviews as new conversation items and ignores dismissed/bot/author reviews", async () => {
    const viewPayload = {
      number: 117,
      title: "FT-6201 ingest",
      url: "https://github.com/jusfy/customer-management-service/pull/117",
      isDraft: false,
      headRefName: "feat/FT-6201",
      headRefOid: "06de7053fee97665c525ae4f0a5a8a9b9511bc81",
      baseRefName: "main",
      body: "https://jusfy.atlassian.net/browse/FT-6201",
      mergeable: "MERGEABLE",
      reviewDecision: "REVIEW_REQUIRED",
      statusCheckRollup: [],
      assignees: [{ login: AUTHOR }],
      reviewRequests: [{ login: "leocaldeirajusfy" }],
      latestReviews: []
    };
    const graphPayload = {
      data: {
        repository: {
          pullRequest: {
            reviewThreads: { nodes: [] },
            comments: { nodes: [] },
            reviews: {
              nodes: [
                {
                  databaseId: 6410336840,
                  state: "COMMENTED",
                  submittedAt: "2026-12-18T12:21:29Z",
                  author: { login: "leocaldeirajusfy", __typename: "User" },
                  body: "Ainda não aprovo. Pedidos antes do approve: 1. Validação em stg.",
                  url: "https://github.com/jusfy/customer-management-service/pull/117#pullrequestreview-6410336840"
                },
                {
                  databaseId: 6410336841,
                  state: "DISMISSED",
                  submittedAt: "2026-12-17T12:00:00Z",
                  author: { login: "leocaldeirajusfy", __typename: "User" },
                  body: "Review antigo dispensado",
                  url: "https://github.com/jusfy/customer-management-service/pull/117#pullrequestreview-6410336841"
                },
                {
                  databaseId: 6410336842,
                  state: "COMMENTED",
                  submittedAt: "2026-12-18T12:25:00Z",
                  author: { login: AUTHOR, __typename: "User" },
                  body: "Comentário do próprio autor",
                  url: "https://github.com/jusfy/customer-management-service/pull/117#pullrequestreview-6410336842"
                },
                {
                  databaseId: 6410336843,
                  state: "COMMENTED",
                  submittedAt: "2026-12-18T12:26:00Z",
                  author: { login: "coderabbitai", __typename: "Bot" },
                  body: "Bot summary",
                  url: "https://github.com/jusfy/customer-management-service/pull/117#pullrequestreview-6410336843"
                }
              ]
            }
          }
        }
      }
    };

    const raw = await collectCarePr("customer-management-service", 117, AUTHOR, async (args) => ({
      exitCode: 0,
      stdout: JSON.stringify(args[0] === "pr" ? viewPayload : graphPayload),
      stderr: ""
    }));

    expect(raw.conversation).toEqual([
      {
        id: "review:6410336840",
        author: "leocaldeirajusfy",
        text: "Ainda não aprovo. Pedidos antes do approve: 1. Validação em stg.",
        version: "2026-12-18T12:21:29Z",
        url: "https://github.com/jusfy/customer-management-service/pull/117#pullrequestreview-6410336840"
      }
    ]);

    const state = careState({
      "customer-management-service#117": {
        threads: {},
        conversation: {},
        laneSeen: "FT-6201|false",
        hygieneSha: viewPayload.headRefOid
      }
    });
    state.global.epicFts = ["FT-6201"];
    const collection = buildCareCollection([raw], state, AUTHOR, NOW);
    const pr = collection.prs[0];
    expect(pr.newConversation).toEqual(["review:6410336840"]);
    expect(pr.pending).toContain("comments");

    const next = applyCareRound({
      state,
      collection,
      results: new Map([
        [
          pr.key,
          {
            key: pr.key,
            threads: { "review:6410336840": "precisa_de_voce" },
            commits: [],
            pushed: false,
            waiting: "",
            summary: "review lido"
          }
        ]
      ]),
      lanesChecked: false,
      now: NOW
    });
    expect(next.prs["customer-management-service#117"].conversation["review:6410336840"]).toBe("2026-12-18T12:21:29Z");
  });
});

const LEO = "leocaldeirajusfy";
const LEO_AT = "2026-12-18T13:51:00Z";
const AUTHOR_COMMIT_AT = "2026-12-18T14:00:00Z";

function gdcReview(
  overrides: {
    review?: string;
    context?: "gdc" | "justracker" | "other" | null;
    requestedReviewers?: string[];
    reviews?: Record<string, string>;
    reviewSubmittedAt?: Record<string, string>;
    headCommits?: Array<{ oid: string; committedAt: string; authorLogin: string; parentCount: number }>;
    decisions?: Array<{ id: string; what: string; manual?: boolean; wait?: boolean; blocking?: boolean }>;
  } = {}
) {
  return {
    review: overrides.review ?? "",
    context: overrides.context === undefined ? ("gdc" as const) : overrides.context,
    requestedReviewers: overrides.requestedReviewers ?? [],
    reviews: overrides.reviews ?? { [LEO]: "COMMENTED" },
    ...("reviewSubmittedAt" in overrides
      ? { reviewSubmittedAt: overrides.reviewSubmittedAt }
      : { reviewSubmittedAt: { [LEO]: LEO_AT } }),
    ...("headCommits" in overrides ? { headCommits: overrides.headCommits } : { headCommits: [] }),
    ...("decisions" in overrides ? { decisions: overrides.decisions } : {})
  };
}

function authorCommit(at: string, authorLogin = AUTHOR, parentCount = 1) {
  return { oid: "aaa111", committedAt: at, authorLogin, parentCount };
}

describe("needsReviewer gdc re-request", () => {
  it("gdc does not ask Leo again without an author commit", () => {
    for (const state of ["COMMENTED", "CHANGES_REQUESTED", "APPROVED"] as const) {
      const pr = gdcReview({ reviews: { [LEO]: state }, headCommits: [] });
      expect(needsReviewer(pr, AUTHOR)).toBe(false);
      expect(needsReviewer(pr, AUTHOR)).toBe(false);
    }
  });

  it("gdc asks Leo again after an author commit", () => {
    const commit = [authorCommit(AUTHOR_COMMIT_AT)];
    expect(needsReviewer(gdcReview({ reviews: { [LEO]: "COMMENTED" }, headCommits: commit }), AUTHOR)).toBe(true);
    expect(needsReviewer(gdcReview({ reviews: { [LEO]: "CHANGES_REQUESTED" }, headCommits: commit }), AUTHOR)).toBe(true);
    expect(
      needsReviewer(
        gdcReview({ review: "APPROVED", reviews: { [LEO]: "APPROVED" }, headCommits: commit }),
        AUTHOR
      )
    ).toBe(true);
  });

  it("gdc ignores merges and commits by others", () => {
    const cases = [
      authorCommit("2026-12-18T14:20:00Z", AUTHOR, 2),
      authorCommit("2026-12-18T14:20:00Z", AUTHOR, 0),
      authorCommit("2026-12-18T14:20:00Z", LEO, 1),
      authorCommit(LEO_AT, AUTHOR, 1),
      authorCommit("2026-12-18T13:40:00Z", AUTHOR, 1),
      { oid: "aaa111", committedAt: AUTHOR_COMMIT_AT, authorLogin: "", parentCount: 1 }
    ];
    for (const commit of cases) {
      expect(needsReviewer(gdcReview({ headCommits: [commit] }), AUTHOR)).toBe(false);
    }
    expect(
      needsReviewer(gdcReview({ headCommits: [authorCommit(AUTHOR_COMMIT_AT, AUTHOR, 1)] }), "otherdev")
    ).toBe(false);
  });

  it("gdc still asks when Leo has not reviewed", () => {
    expect(needsReviewer(gdcReview({ reviews: {}, reviewSubmittedAt: {}, headCommits: [] }), AUTHOR)).toBe(true);
    expect(
      needsReviewer(
        gdcReview({ reviews: {}, reviewSubmittedAt: {}, requestedReviewers: [LEO], headCommits: [] }),
        AUTHOR
      )
    ).toBe(false);
    expect(
      needsReviewer(
        gdcReview({ reviews: { someoneelse: "COMMENTED" }, reviewSubmittedAt: { someoneelse: LEO_AT }, headCommits: [] }),
        AUTHOR
      )
    ).toBe(true);
    expect(
      needsReviewer(
        gdcReview({ requestedReviewers: [LEO], headCommits: [authorCommit(AUTHOR_COMMIT_AT)] }),
        AUTHOR
      )
    ).toBe(false);
  });

  it("justracker reviewer rule stays", () => {
    const present = {
      context: "justracker" as const,
      reviewSubmittedAt: { [LEO]: LEO_AT },
      headCommits: [authorCommit(AUTHOR_COMMIT_AT)]
    };
    expect(needsReviewer(gdcReview({ ...present, review: "", requestedReviewers: [], reviews: {} }), AUTHOR)).toBe(true);
    expect(needsReviewer(gdcReview({ ...present, requestedReviewers: [LEO], reviews: {} }), AUTHOR)).toBe(false);
    expect(needsReviewer(gdcReview({ ...present, reviews: { [LEO]: "COMMENTED" } }), AUTHOR)).toBe(false);
    expect(needsReviewer(gdcReview({ ...present, review: "APPROVED", reviews: {} }), AUTHOR)).toBe(false);
  });

  it("other context does not ask for a reviewer", () => {
    const commit = [authorCommit(AUTHOR_COMMIT_AT)];
    expect(needsReviewer(gdcReview({ context: "other", headCommits: commit }), AUTHOR)).toBe(false);
    expect(needsReviewer(gdcReview({ context: null, headCommits: commit }), AUTHOR)).toBe(false);
  });

  it("missing review time keeps today's reviewer rule", () => {
    expect(needsReviewer(gdcReview({ reviewSubmittedAt: undefined, reviews: { [LEO]: "COMMENTED" } }), AUTHOR)).toBe(true);
    expect(needsReviewer(gdcReview({ headCommits: undefined, reviews: { [LEO]: "COMMENTED" } }), AUTHOR)).toBe(true);
    expect(
      needsReviewer(
        gdcReview({ reviewSubmittedAt: { [LEO]: "v2" }, headCommits: [], reviews: { [LEO]: "COMMENTED" } }),
        AUTHOR
      )
    ).toBe(true);
    expect(needsReviewer(gdcReview({ reviewSubmittedAt: undefined, headCommits: undefined, reviews: { [LEO]: "CHANGES_REQUESTED" } }), AUTHOR)).toBe(false);
    expect(
      needsReviewer(
        gdcReview({ reviewSubmittedAt: undefined, headCommits: undefined, requestedReviewers: [LEO], reviews: {} }),
        AUTHOR
      )
    ).toBe(false);
    expect(needsReviewer(gdcReview({ review: "APPROVED", reviewSubmittedAt: undefined, headCommits: undefined, reviews: {} }), AUTHOR)).toBe(false);
  });

  it("dismissed review still asks for Leo", () => {
    expect(
      needsReviewer(gdcReview({ reviews: { [LEO]: "DISMISSED" }, reviewSubmittedAt: { [LEO]: LEO_AT }, headCommits: [] }), AUTHOR)
    ).toBe(true);
  });

  it("approved review by someone else does not ask Leo", () => {
    expect(
      needsReviewer(
        gdcReview({
          review: "APPROVED",
          reviews: { [LEO]: "COMMENTED" },
          reviewSubmittedAt: { [LEO]: LEO_AT },
          headCommits: [authorCommit(AUTHOR_COMMIT_AT)]
        }),
        AUTHOR
      )
    ).toBe(false);
  });

  it("does not request reviewer when a blocking decision is open", () => {
    expect(
      needsReviewer(
        gdcReview({
          reviews: { [LEO]: "CHANGES_REQUESTED" },
          headCommits: [authorCommit(AUTHOR_COMMIT_AT)],
          decisions: [{ id: "D1", what: "Ajustar contrato", blocking: true }]
        }),
        AUTHOR
      )
    ).toBe(false);
  });

  it("does not request reviewer when a blocking manual item is open", () => {
    expect(
      needsReviewer(
        gdcReview({
          reviews: {},
          reviewSubmittedAt: {},
          headCommits: [],
          decisions: [{ id: "D2", what: "Rodar migration em stg", manual: true, blocking: true }]
        }),
        AUTHOR
      )
    ).toBe(false);
  });

  it("still requests reviewer when open items are non-blocking or have undefined blocking", () => {
    const commit = [authorCommit(AUTHOR_COMMIT_AT)];
    expect(
      needsReviewer(
        gdcReview({
          reviews: { [LEO]: "COMMENTED" },
          headCommits: commit,
          decisions: [{ id: "D1", what: "Sugestão de nome", blocking: false }]
        }),
        AUTHOR
      )
    ).toBe(true);
    expect(
      needsReviewer(
        gdcReview({
          reviews: { [LEO]: "COMMENTED" },
          headCommits: commit,
          decisions: [{ id: "D2", what: "Item antigo sem flag" }]
        }),
        AUTHOR
      )
    ).toBe(true);
  });
});

describe("collectCarePr review time and commits", () => {
  it("collect maps review time and head commits", async () => {
    const view = {
      number: 117,
      title: "FT-6201 ingest",
      url: "https://github.com/jusfy/customer-management-service/pull/117",
      isDraft: false,
      headRefName: "feat/FT-6201",
      headRefOid: "abc",
      baseRefName: "main",
      body: "https://jusfy.atlassian.net/browse/FT-6201",
      mergeable: "MERGEABLE",
      reviewDecision: "REVIEW_REQUIRED",
      statusCheckRollup: [],
      assignees: [{ login: AUTHOR }],
      reviewRequests: [],
      latestReviews: [{ author: { login: LEO }, state: "COMMENTED" }]
    };
    const graph = (totalCount: number | string) => ({
      data: {
        repository: {
          pullRequest: {
            reviewThreads: { nodes: [] },
            comments: { nodes: [] },
            reviews: {
              nodes: [
                {
                  state: "APPROVED",
                  submittedAt: "2026-12-18T13:11:00Z",
                  author: { login: LEO, __typename: "User" },
                  body: "primeira",
                  url: "https://github.com/jusfy/customer-management-service/pull/117#pullrequestreview-1"
                },
                {
                  state: "COMMENTED",
                  submittedAt: LEO_AT,
                  author: { login: LEO, __typename: "User" },
                  body: "segunda",
                  url: "https://github.com/jusfy/customer-management-service/pull/117#pullrequestreview-2"
                },
                {
                  state: "COMMENTED",
                  submittedAt: "v2",
                  author: { login: "ghost", __typename: "User" },
                  body: "sem data",
                  url: "https://github.com/jusfy/customer-management-service/pull/117#pullrequestreview-3"
                }
              ]
            },
            commits: {
              nodes: [
                {
                  commit: {
                    oid: "aaa111",
                    committedDate: AUTHOR_COMMIT_AT,
                    author: { user: { login: AUTHOR } },
                    parents: { totalCount }
                  }
                }
              ]
            }
          }
        }
      }
    });
    const run = (payload: unknown) => async () => ({ exitCode: 0, stdout: JSON.stringify(payload), stderr: "" });

    const raw = await collectCarePr("customer-management-service", 117, AUTHOR, async (args) =>
      run(args[0] === "pr" ? view : graph(1))()
    );
    expect(raw.reviews).toEqual({ [LEO]: "COMMENTED" });
    expect(raw.reviewSubmittedAt).toEqual({ [LEO]: LEO_AT });
    expect(raw.headCommits).toEqual([
      { oid: "aaa111", committedAt: AUTHOR_COMMIT_AT, authorLogin: AUTHOR, parentCount: 1 }
    ]);

    await expect(
      collectCarePr("customer-management-service", 117, AUTHOR, async (args) => run(args[0] === "pr" ? view : graph("2"))())
    ).rejects.toThrow();
  });

  it("latestReviews keeps Leo's review time outside the graphql window", async () => {
    const view = {
      number: 117,
      title: "FT-6201 ingest",
      url: "https://github.com/jusfy/customer-management-service/pull/117",
      isDraft: false,
      headRefName: "feat/FT-6201",
      headRefOid: "abc",
      baseRefName: "main",
      body: "https://jusfy.atlassian.net/browse/FT-6201",
      mergeable: "MERGEABLE",
      reviewDecision: "REVIEW_REQUIRED",
      statusCheckRollup: [],
      assignees: [{ login: AUTHOR }],
      reviewRequests: [],
      latestReviews: [{ author: { login: LEO }, state: "COMMENTED", submittedAt: LEO_AT }]
    };
    const graph = {
      data: {
        repository: {
          pullRequest: {
            reviewThreads: { nodes: [] },
            comments: { nodes: [] },
            reviews: {
              nodes: Array.from({ length: 30 }, (_, index) => ({
                state: "COMMENTED",
                submittedAt: "2026-12-18T12:00:00Z",
                author: { login: `other${index}`, __typename: "User" },
                body: "",
                url: `https://github.com/jusfy/customer-management-service/pull/117#pullrequestreview-${index}`
              }))
            },
            commits: { nodes: [] }
          }
        }
      }
    };
    const raw = await collectCarePr("customer-management-service", 117, AUTHOR, async (args) => ({
      exitCode: 0,
      stdout: JSON.stringify(args[0] === "pr" ? view : graph),
      stderr: ""
    }));
    expect(graph.data.repository.pullRequest.reviews.nodes.some((review) => review.author.login === LEO)).toBe(false);
    expect(raw.reviewSubmittedAt?.[LEO]).toBe(LEO_AT);
    expect(
      needsReviewer(
        {
          review: raw.review,
          context: "gdc",
          requestedReviewers: raw.requestedReviewers,
          reviews: raw.reviews,
          reviewSubmittedAt: raw.reviewSubmittedAt,
          headCommits: raw.headCommits
        },
        AUTHOR
      )
    ).toBe(false);
  });

  it("collect asks for the last commits and re-requests after one", async () => {
    let query = "";
    const view = {
      number: 117,
      title: "FT-6201 ingest",
      url: "https://github.com/jusfy/customer-management-service/pull/117",
      isDraft: false,
      headRefName: "feat/FT-6201",
      headRefOid: "abc",
      baseRefName: "main",
      body: "https://jusfy.atlassian.net/browse/FT-6201",
      mergeable: "MERGEABLE",
      reviewDecision: "REVIEW_REQUIRED",
      statusCheckRollup: [],
      assignees: [{ login: AUTHOR }],
      reviewRequests: [],
      latestReviews: [{ author: { login: LEO }, state: "COMMENTED", submittedAt: LEO_AT }]
    };
    const graph = {
      data: {
        repository: {
          pullRequest: {
            reviewThreads: { nodes: [] },
            comments: { nodes: [] },
            reviews: {
              nodes: [
                {
                  state: "COMMENTED",
                  submittedAt: LEO_AT,
                  author: { login: LEO, __typename: "User" },
                  body: "segunda",
                  url: "https://github.com/jusfy/customer-management-service/pull/117#pullrequestreview-2"
                }
              ]
            },
            commits: {
              nodes: [
                {
                  commit: {
                    oid: "aaa111",
                    committedDate: AUTHOR_COMMIT_AT,
                    author: { user: { login: AUTHOR } },
                    parents: { totalCount: 1 }
                  }
                }
              ]
            }
          }
        }
      }
    };
    const raw = await collectCarePr("customer-management-service", 117, AUTHOR, async (args) => {
      if (args[0] === "api") {
        query = args.find((arg) => arg.startsWith("query=")) ?? "";
      }
      return { exitCode: 0, stdout: JSON.stringify(args[0] === "pr" ? view : graph), stderr: "" };
    });
    expect(query).toContain("commits(last:100)");
    expect(raw.headCommits).toEqual([
      { oid: "aaa111", committedAt: AUTHOR_COMMIT_AT, authorLogin: AUTHOR, parentCount: 1 }
    ]);
    expect(raw.reviewSubmittedAt).toEqual({ [LEO]: LEO_AT });
    expect(
      needsReviewer(
        {
          review: raw.review,
          context: "gdc",
          requestedReviewers: raw.requestedReviewers,
          reviews: raw.reviews,
          reviewSubmittedAt: raw.reviewSubmittedAt,
          headCommits: raw.headCommits
        },
        AUTHOR
      )
    ).toBe(true);
  });
});
