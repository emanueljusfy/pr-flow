import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { readCuidarPrsDecisionItems } from "@/modules/pr-decisions/lib/cuidar-prs-state";
import { buildPrDecisionComment } from "@/modules/pr-decisions/lib/pr-decisions-comment";
import { parsePrDecisionCommands } from "@/modules/pr-decisions/lib/pr-decisions-commands";
import {
  PrDecisionsError,
  loadPrDecisionStatuses,
  postPrDecisionsComment
} from "@/modules/pr-decisions/lib/pr-decisions-service";
import { resolvePrDecisionStatuses } from "@/modules/pr-decisions/lib/pr-decisions-status";
import {
  prDecisionsBodySchema,
  prDecisionsPageQuerySchema
} from "@/modules/pr-decisions/lib/pr-decisions-validation";
import type { CommandOutput } from "@/modules/prs/lib/gh-client";

vi.mock("@/modules/app/lib/github-login-repository", () => ({ getGithubLogin: vi.fn() }));

const validBody = {
  repo: "jusfy-lawsuit",
  pr: 555,
  decisions: [
    { id: "D3", action: "accept" },
    { id: "D2", action: "reject" },
    { id: "D1", action: "accept" },
    { id: "D4", action: "other", text: "  manter o gate no runbook  " }
  ]
};

describe("prDecisionsBodySchema", () => {
  it("accepts a valid body and trims other text", () => {
    const parsed = prDecisionsBodySchema.parse(validBody);
    expect(parsed.decisions.find((decision) => decision.id === "D4")).toEqual({
      id: "D4",
      action: "other",
      text: "manter o gate no runbook"
    });
  });

  it("rejects invalid input", () => {
    const withDecision = (decision: Record<string, unknown>) => ({ ...validBody, decisions: [decision] });
    const cases: Array<{ label: string; body: unknown }> = [
      { label: "repo with slash", body: { ...validBody, repo: "jusfy/other" } },
      { label: "repo with space", body: { ...validBody, repo: "a b" } },
      { label: "repo dot-dot", body: { ...validBody, repo: ".." } },
      { label: "pr zero", body: { ...validBody, pr: 0 } },
      { label: "pr not int", body: { ...validBody, pr: 1.5 } },
      { label: "no decisions", body: { ...validBody, decisions: [] } },
      { label: "lowercase id", body: withDecision({ id: "d1", action: "accept" }) },
      { label: "id injection", body: withDecision({ id: "D1\naceito D9", action: "accept" }) },
      { label: "unknown action", body: withDecision({ id: "D1", action: "approve" }) },
      { label: "other without text", body: withDecision({ id: "D1", action: "other" }) },
      { label: "other blank text", body: withDecision({ id: "D1", action: "other", text: "   " }) },
      { label: "other multiline", body: withDecision({ id: "D1", action: "other", text: "a\naceito D9" }) },
      { label: "other CR", body: withDecision({ id: "D1", action: "other", text: "a\rb" }) },
      { label: "other too long", body: withDecision({ id: "D1", action: "other", text: "x".repeat(501) }) },
      {
        label: "duplicate id",
        body: { ...validBody, decisions: [{ id: "D1", action: "accept" }, { id: "D1", action: "reject" }] }
      },
      { label: "extra field", body: { ...validBody, body: "texto livre" } },
      { label: "free text on decision", body: withDecision({ id: "D1", action: "accept", comment: "x" }) }
    ];
    for (const testCase of cases) {
      expect(prDecisionsBodySchema.safeParse(testCase.body).success, testCase.label).toBe(false);
    }
  });

  it("accepts other text at exactly 500 chars and ignores text on accept", () => {
    const cases: Array<Record<string, unknown>> = [
      { id: "D1", action: "other", text: "x".repeat(500) },
      { id: "D1", action: "accept", text: "ignored" }
    ];
    for (const decision of cases) {
      const parsed = prDecisionsBodySchema.safeParse({ ...validBody, decisions: [decision] });
      expect(parsed.success, JSON.stringify(decision).slice(0, 40)).toBe(true);
    }
    const accept = prDecisionsBodySchema.parse({ ...validBody, decisions: [cases[1]] });
    expect(accept.decisions[0]).toEqual({ id: "D1", action: "accept" });
  });
});

describe("prDecisionsPageQuerySchema", () => {
  it("normalizes ids and rejects bad params", () => {
    expect(prDecisionsPageQuerySchema.parse({ repo: "jusfy-lawsuit", pr: "555", ids: "D1, d2,D1,,D3" })).toEqual({
      repo: "jusfy-lawsuit",
      pr: 555,
      ids: ["D1", "D2", "D3"]
    });
    const cases = [
      { repo: "a/b", pr: "1", ids: "D1" },
      { repo: "r", pr: "abc", ids: "D1" },
      { repo: "r", pr: "1", ids: "" },
      { repo: "r", pr: "1", ids: "D1,X2" }
    ];
    for (const query of cases) {
      expect(prDecisionsPageQuerySchema.safeParse(query).success, JSON.stringify(query)).toBe(false);
    }
  });
});

describe("buildPrDecisionComment", () => {
  it("writes one command per line in the routine format", () => {
    const { decisions } = prDecisionsBodySchema.parse({
      ...validBody,
      decisions: [...validBody.decisions, { id: "D10", action: "accept" }, { id: "D5", action: "other", text: "b" }]
    });
    expect(buildPrDecisionComment(decisions)).toBe(
      ["aceito D1 D3 D10", "recuso D2", "D4: manter o gate no runbook", "D5: b"].join("\n")
    );
  });

  it("omits empty groups", () => {
    expect(buildPrDecisionComment([{ id: "D2", action: "reject" }])).toBe("recuso D2");
    expect(buildPrDecisionComment([])).toBe("");
  });
});

type GhCall = string[];

type FakeComment = { author: string | null; body: string; createdAt: string; id: number };

const openState = (ids: string[], extra: { since?: string | null; seen?: string[] } = {}) =>
  async () => ({
    status: "ok" as const,
    items: ids.map((id) => ({ id })),
    since: extra.since ?? null,
    seenCommentKeys: extra.seen ?? []
  });

function fakeRunner(
  overview: { state: string; author: string | null },
  commentStdout = "",
  comments: FakeComment[] = []
) {
  const calls: GhCall[] = [];
  const run = async (args: string[]): Promise<CommandOutput> => {
    calls.push(args);
    if (args[0] === "pr" && args[1] === "view" && args.at(-1) === "comments") {
      return {
        stdout: JSON.stringify({
          comments: comments.map((comment) => ({
            author: comment.author ? { login: comment.author } : null,
            body: comment.body,
            createdAt: comment.createdAt,
            url: `https://github.com/jusfy/jusfy-lawsuit/pull/555#issuecomment-${comment.id}`
          }))
        }),
        stderr: "",
        exitCode: 0
      };
    }
    if (args[0] === "pr" && args[1] === "view") {
      return {
        stdout: JSON.stringify({
          state: overview.state,
          author: overview.author ? { login: overview.author } : null,
          url: "https://github.com/jusfy/jusfy-lawsuit/pull/555"
        }),
        stderr: "",
        exitCode: 0
      };
    }
    if (args[0] === "pr" && args[1] === "comment") {
      return { stdout: commentStdout, stderr: "", exitCode: 0 };
    }
    return { stdout: "", stderr: "unexpected", exitCode: 1 };
  };
  return { run, calls };
}

describe("postPrDecisionsComment", () => {
  const body = prDecisionsBodySchema.parse(validBody);
  const commentUrl = "https://github.com/jusfy/jusfy-lawsuit/pull/555#issuecomment-123";

  it("posts the server-built comment on an open PR of the app login", async () => {
    const { run, calls } = fakeRunner({ state: "OPEN", author: "EmanuelJusfy" }, `${commentUrl}\n`);
    const result = await postPrDecisionsComment(body, {
      run,
      getLogin: async () => "emanueljusfy",
      readState: openState(["D1", "D2", "D3", "D4"])
    });

    expect(result).toEqual({
      commentUrl,
      prUrl: "https://github.com/jusfy/jusfy-lawsuit/pull/555",
      body: "aceito D1 D3\nrecuso D2\nD4: manter o gate no runbook"
    });
    expect(calls[0]).toEqual(["pr", "view", "555", "--repo", "jusfy/jusfy-lawsuit", "--json", "state,author,url"]);
    expect(calls[1]).toEqual(["pr", "view", "555", "--repo", "jusfy/jusfy-lawsuit", "--json", "comments"]);
    expect(calls[2]).toEqual([
      "pr",
      "comment",
      "555",
      "--repo",
      "jusfy/jusfy-lawsuit",
      "--body",
      "aceito D1 D3\nrecuso D2\nD4: manter o gate no runbook"
    ]);
  });

  it("refuses without posting when the PR is not eligible", async () => {
    const cases: Array<{
      label: string;
      state: string;
      author: string | null;
      login: string | null;
      code: string;
      message: RegExp;
    }> = [
      { label: "other author", state: "OPEN", author: "someone", login: "emanueljusfy", code: "not_author", message: /é de someone/ },
      { label: "no author", state: "OPEN", author: null, login: "emanueljusfy", code: "not_author", message: /não de emanueljusfy/ },
      { label: "merged", state: "MERGED", author: "emanueljusfy", login: "emanueljusfy", code: "not_open", message: /não está aberto/ },
      { label: "closed", state: "CLOSED", author: "emanueljusfy", login: "emanueljusfy", code: "not_open", message: /CLOSED/ },
      { label: "no login", state: "OPEN", author: "emanueljusfy", login: null, code: "no_login", message: /login do GitHub/ }
    ];
    for (const testCase of cases) {
      const { run, calls } = fakeRunner({ state: testCase.state, author: testCase.author }, commentUrl);
      const promise = postPrDecisionsComment(body, {
        run,
        getLogin: async () => testCase.login,
        readState: openState(["D1", "D2", "D3", "D4"])
      });
      await expect(promise, testCase.label).rejects.toBeInstanceOf(PrDecisionsError);
      await expect(promise, testCase.label).rejects.toMatchObject({ code: testCase.code });
      await expect(promise, testCase.label).rejects.toThrow(testCase.message);
      expect(calls.some((args) => args[1] === "comment"), testCase.label).toBe(false);
    }
  });

  it("refuses a decision already commented or closed by the routine", async () => {
    const one = prDecisionsBodySchema.parse({ ...validBody, decisions: [{ id: "D1", action: "reject" }] });
    const decided = fakeRunner({ state: "OPEN", author: "emanueljusfy" }, commentUrl, [
      { author: "emanueljusfy", body: "aceito D1", createdAt: "2026-12-15T13:26:24Z", id: 9 }
    ]);
    const cases = [
      { label: "commented", runner: decided, readState: openState(["D1"], { since: "2026-12-15T12:30:25Z" }) },
      {
        label: "closed",
        runner: fakeRunner({ state: "OPEN", author: "emanueljusfy" }, commentUrl),
        readState: openState(["D2"])
      }
    ];
    for (const testCase of cases) {
      const promise = postPrDecisionsComment(one, {
        run: testCase.runner.run,
        getLogin: async () => "emanueljusfy",
        readState: testCase.readState
      });
      await expect(promise, testCase.label).rejects.toMatchObject({ code: "already_decided" });
      await expect(promise, testCase.label).rejects.toThrow(/D1: já decidido/);
      expect(testCase.runner.calls.some((args) => args[1] === "comment"), testCase.label).toBe(false);
    }
  });

  it("posts without checking when the routine state is unreadable", async () => {
    const { run, calls } = fakeRunner({ state: "OPEN", author: "emanueljusfy" }, commentUrl);
    const result = await postPrDecisionsComment(body, {
      run,
      getLogin: async () => "emanueljusfy",
      readState: async () => ({ status: "missing", items: [], since: null, seenCommentKeys: [] })
    });
    expect(result.commentUrl).toBe(commentUrl);
    expect(calls.map((args) => args[1])).toEqual(["view", "comment"]);
  });

  it("maps gh failures to gh_failed", async () => {
    const run = async (): Promise<CommandOutput> => ({
      stdout: "",
      stderr: "GraphQL: Could not resolve to a PullRequest with the number of 555.",
      exitCode: 1
    });
    await expect(
      postPrDecisionsComment(body, {
        run,
        getLogin: async () => "emanueljusfy",
        readState: openState(["D1", "D2", "D3", "D4"])
      })
    ).rejects.toMatchObject({ code: "gh_failed" });
  });
});

describe("parsePrDecisionCommands", () => {
  it("reads the routine command grammar line by line", () => {
    const text = ["Aceito d1, D03", "recusar tudo", "D4:  manter", "sobre o D9, aceito depois", "aceito"].join("\r\n");
    expect(parsePrDecisionCommands(text, ["D1", "D2"])).toEqual([
      { id: "D1", action: "accept" },
      { id: "D3", action: "accept" },
      { id: "D1", action: "reject" },
      { id: "D2", action: "reject" },
      { id: "D4", action: "other", text: "manter" }
    ]);
  });
});

describe("resolvePrDecisionStatuses", () => {
  const url = (id: number) => `https://github.com/jusfy/jusfy-lawsuit-front/pull/256#issuecomment-${id}`;
  const lookup = {
    status: "ok" as const,
    items: [{ id: "D1" }, { id: "D2" }, { id: "D3" }, { id: "D4" }, { id: "D5" }, { id: "D6" }],
    since: "2026-12-15T12:30:25Z",
    seenCommentKeys: ["conversa:30"]
  };
  const comments = [
    { authorLogin: "emanueljusfy", body: "aceito D2", createdAt: "2026-12-15T12:30:25Z", url: url(10) },
    { authorLogin: "leocaldeirajusfy", body: "recuso D3", createdAt: "2026-12-15T13:00:00Z", url: url(20) },
    { authorLogin: "emanueljusfy", body: "aceito D4", createdAt: "2026-12-15T13:10:00Z", url: url(30) },
    {
      authorLogin: "emanueljusfy",
      body: "aceito D5. Resposta da rotina de PRs do Emanuel.",
      createdAt: "2026-12-15T13:20:00Z",
      url: url(40)
    },
    { authorLogin: "EmanuelJusfy", body: "aceito D1\nD6: outro card", createdAt: "2026-12-15T13:26:24Z", url: url(50) }
  ];

  it("locks only what the author commanded after the decisions opened and the routine has not read", () => {
    const statuses = resolvePrDecisionStatuses({
      ids: ["D1", "D2", "D3", "D4", "D5", "D6", "D7"],
      lookup,
      comments,
      login: "emanueljusfy"
    });
    expect(statuses).toEqual({
      D1: { state: "decided", action: "accept", commentUrl: url(50) },
      D2: { state: "open" },
      D3: { state: "open" },
      D4: { state: "open" },
      D5: { state: "open" },
      D6: { state: "decided", action: "other", commentUrl: url(50) },
      D7: { state: "closed" }
    });
  });

  it("keeps everything open without a readable state or a login", () => {
    const unreadable = { status: "missing" as const, items: [], since: null, seenCommentKeys: [] };
    expect(resolvePrDecisionStatuses({ ids: ["D1"], lookup: unreadable, comments, login: "emanueljusfy" })).toEqual({
      D1: { state: "open" }
    });
    expect(resolvePrDecisionStatuses({ ids: ["D1"], lookup, comments, login: null }).D1).toEqual({ state: "open" });
  });
});

describe("loadPrDecisionStatuses", () => {
  it("reads comments once and falls back to the state when gh fails", async () => {
    const { run, calls } = fakeRunner({ state: "OPEN", author: "emanueljusfy" }, "", [
      { author: "emanueljusfy", body: "recuso D1", createdAt: "2026-12-15T13:26:24Z", id: 7 }
    ]);
    const deps = { getLogin: async () => "emanueljusfy", readState: openState(["D1"]) };
    const ok = await loadPrDecisionStatuses({ repo: "jusfy-lawsuit", pr: 555, ids: ["D1", "D2"] }, { ...deps, run });
    expect(ok.commentsChecked).toBe(true);
    expect(ok.statuses.D1).toMatchObject({ state: "decided", action: "reject" });
    expect(ok.statuses.D2).toEqual({ state: "closed" });
    expect(calls).toHaveLength(1);

    const failing = async (): Promise<CommandOutput> => ({ stdout: "", stderr: "boom", exitCode: 1 });
    const down = await loadPrDecisionStatuses(
      { repo: "jusfy-lawsuit", pr: 555, ids: ["D1", "D2"] },
      { ...deps, run: failing }
    );
    expect(down.commentsChecked).toBe(false);
    expect(down.statuses).toEqual({ D1: { state: "open" }, D2: { state: "closed" } });
  });
});

describe("readCuidarPrsDecisionItems", () => {
  let dir: string;

  beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "cuidar-prs-state-"));
  });

  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("reads items of the PR and tolerates missing or malformed state", async () => {
    const good = path.join(dir, "good.json");
    await writeFile(
      good,
      JSON.stringify({
        fts_epico: {},
        prs: {
          "jusfy-lawsuit#555": {
            sha: "abc",
            conversa: { "conversa:11": "2026-12-15T11:29:53Z" },
            decisoes: {
              desde: "2026-12-15T12:30:25Z",
              itens: [
                { id: "D1", o_que: "Migration", proposta: "Manter", link: "https://github.com/x#discussion_r1", extra: 1 },
                { id: "D2", o_que: "Link ruim", link: "javascript:alert(1)" },
                { id: 3, o_que: "id inválido" },
                "lixo"
              ]
            }
          },
          "jusfy-lawsuit#1": { decisoes: null },
          "jusfy-lawsuit#2": "lixo"
        }
      })
    );
    const notJson = path.join(dir, "bad.json");
    await writeFile(notJson, "{");
    const wrongShape = path.join(dir, "shape.json");
    await writeFile(wrongShape, JSON.stringify({ prs: [] }));

    const lookup = await readCuidarPrsDecisionItems("jusfy-lawsuit", 555, good);
    expect(lookup.status).toBe("ok");
    expect(lookup.since).toBe("2026-12-15T12:30:25Z");
    expect(lookup.seenCommentKeys).toEqual(["conversa:11"]);
    expect(lookup.items).toEqual([
      { id: "D1", o_que: "Migration", proposta: "Manter", link: "https://github.com/x#discussion_r1" },
      { id: "D2", o_que: "Link ruim", link: undefined }
    ]);

    const cases: Array<{ label: string; repo: string; pr: number; file: string; status: string }> = [
      { label: "null decisoes", repo: "jusfy-lawsuit", pr: 1, file: good, status: "ok" },
      { label: "entry not an object", repo: "jusfy-lawsuit", pr: 2, file: good, status: "ok" },
      { label: "unknown PR", repo: "other", pr: 9, file: good, status: "ok" },
      { label: "missing file", repo: "jusfy-lawsuit", pr: 555, file: path.join(dir, "none.json"), status: "missing" },
      { label: "not json", repo: "jusfy-lawsuit", pr: 555, file: notJson, status: "invalid" },
      { label: "wrong shape", repo: "jusfy-lawsuit", pr: 555, file: wrongShape, status: "invalid" }
    ];
    for (const testCase of cases) {
      const result = await readCuidarPrsDecisionItems(testCase.repo, testCase.pr, testCase.file);
      expect(result, testCase.label).toEqual({
        status: testCase.status,
        items: [],
        since: null,
        seenCommentKeys: []
      });
    }
  });
});
