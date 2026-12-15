import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  readCuidarPrsDecisionItems,
  type CuidarPrsDecisionLookup
} from "@/modules/pr-decisions/lib/cuidar-prs-state";
import {
  decidedIdsInComment,
  resolvePrDecisionStatuses
} from "@/modules/pr-decisions/lib/pr-decisions-answered";
import { buildPrDecisionComment } from "@/modules/pr-decisions/lib/pr-decisions-comment";
import {
  PrDecisionsError,
  loadPrDecisionsView,
  postPrDecisionsComment
} from "@/modules/pr-decisions/lib/pr-decisions-service";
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

type FakeComment = { author: string; body: string; createdAt?: string; url?: string };

function fakeRunner(
  overview: { state: string; author: string | null; comments?: FakeComment[] },
  commentStdout = ""
) {
  const calls: GhCall[] = [];
  const run = async (args: string[]): Promise<CommandOutput> => {
    calls.push(args);
    if (args[0] === "pr" && args[1] === "view") {
      return {
        stdout: JSON.stringify({
          state: overview.state,
          author: overview.author ? { login: overview.author } : null,
          url: "https://github.com/jusfy/jusfy-lawsuit/pull/555",
          comments: (overview.comments ?? []).map((comment) => ({
            author: { login: comment.author },
            body: comment.body,
            createdAt: comment.createdAt ?? "2026-12-14T12:00:00Z",
            url: comment.url ?? "https://github.com/jusfy/jusfy-lawsuit/pull/555#issuecomment-9"
          }))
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

const openState = async (): Promise<CuidarPrsDecisionLookup> => ({
  status: "ok",
  items: ["D1", "D2", "D3", "D4"].map((id) => ({ id, o_que: `item ${id}` })),
  since: "2026-12-14T10:00:00Z"
});

describe("postPrDecisionsComment", () => {
  const body = prDecisionsBodySchema.parse(validBody);
  const commentUrl = "https://github.com/jusfy/jusfy-lawsuit/pull/555#issuecomment-123";

  it("posts the server-built comment on an open PR of the app login", async () => {
    const { run, calls } = fakeRunner({ state: "OPEN", author: "EmanuelJusfy" }, `${commentUrl}\n`);
    const result = await postPrDecisionsComment(body, {
      run,
      getLogin: async () => "emanueljusfy",
      readState: openState
    });

    expect(result).toEqual({
      commentUrl,
      prUrl: "https://github.com/jusfy/jusfy-lawsuit/pull/555",
      body: "aceito D1 D3\nrecuso D2\nD4: manter o gate no runbook"
    });
    expect(calls[0]).toEqual(["pr", "view", "555", "--repo", "jusfy/jusfy-lawsuit", "--json", "state,author,url,comments"]);
    expect(calls[1]).toEqual([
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
        readState: openState
      });
      await expect(promise, testCase.label).rejects.toBeInstanceOf(PrDecisionsError);
      await expect(promise, testCase.label).rejects.toMatchObject({ code: testCase.code });
      await expect(promise, testCase.label).rejects.toThrow(testCase.message);
      expect(calls.some((args) => args[1] === "comment"), testCase.label).toBe(false);
    }
  });

  it("refuses without posting when a decision was already answered or handled", async () => {
    const cases: Array<{
      label: string;
      comments?: FakeComment[];
      readState?: () => Promise<CuidarPrsDecisionLookup>;
      locked: RegExp;
    }> = [
      {
        label: "owner already commented D2",
        comments: [{ author: "EmanuelJusfy", body: "recuso D2" }],
        locked: /: D2\. Recarregue/
      },
      {
        label: "owner accepted everything after the batch opened",
        comments: [{ author: "emanueljusfy", body: "aceito tudo", createdAt: "2026-12-14T11:00:00Z" }],
        locked: /: D1, D2, D3, D4\. Recarregue/
      },
      {
        label: "routine removed D3 from the state",
        readState: async () => ({
          status: "ok",
          items: [{ id: "D1" }, { id: "D2" }, { id: "D4" }]
        }),
        locked: /: D3\. Recarregue/
      }
    ];
    for (const testCase of cases) {
      const { run, calls } = fakeRunner({ state: "OPEN", author: "emanueljusfy", comments: testCase.comments }, commentUrl);
      const promise = postPrDecisionsComment(body, {
        run,
        getLogin: async () => "emanueljusfy",
        readState: testCase.readState ?? openState
      });
      await expect(promise, testCase.label).rejects.toMatchObject({ code: "already_decided" });
      await expect(promise, testCase.label).rejects.toThrow(testCase.locked);
      expect(calls.some((args) => args[1] === "comment"), testCase.label).toBe(false);
    }
  });

  it("still posts when only other people, the routine or an old 'tudo' mention the IDs", async () => {
    const comments: FakeComment[] = [
      { author: "leo", body: "aceito D1" },
      { author: "emanueljusfy", body: "D1: feito em abc.\nResposta da rotina de PRs do Emanuel." },
      { author: "emanueljusfy", body: "aceito tudo", createdAt: "2026-12-13T09:00:00Z" },
      { author: "emanueljusfy", body: "valeu, vou olhar o D1 amanhã" }
    ];
    const { run, calls } = fakeRunner({ state: "OPEN", author: "emanueljusfy", comments }, commentUrl);
    await postPrDecisionsComment(body, { run, getLogin: async () => "emanueljusfy", readState: openState });
    expect(calls.some((args) => args[1] === "comment")).toBe(true);
  });

  it("maps gh failures to gh_failed", async () => {
    const run = async (): Promise<CommandOutput> => ({
      stdout: "",
      stderr: "GraphQL: Could not resolve to a PullRequest with the number of 555.",
      exitCode: 1
    });
    await expect(
      postPrDecisionsComment(body, { run, getLogin: async () => "emanueljusfy" })
    ).rejects.toMatchObject({ code: "gh_failed" });
  });
});

describe("decidedIdsInComment", () => {
  it("reads the same commands as the routine", () => {
    const all = ["D1", "D2", "D3"];
    const cases: Array<{ text: string; ids: string[] }> = [
      { text: "aceito D1 D3", ids: ["D1", "D3"] },
      { text: "Recuso d02", ids: ["D2"] },
      { text: "aceitar todas", ids: all },
      { text: "D4: manter o gate\nrecusa D1", ids: ["D4", "D1"] },
      { text: "acho que o D1 tá certo", ids: [] },
      { text: "D5:", ids: [] },
      { text: "aceitoD1", ids: [] }
    ];
    for (const testCase of cases) {
      expect(decidedIdsInComment(testCase.text, all), testCase.text).toEqual(testCase.ids);
    }
  });
});

describe("resolvePrDecisionStatuses", () => {
  it("prefers the answer link, then the state file, and trusts nothing when the state is unreadable", () => {
    const comments = [
      {
        authorLogin: "emanueljusfy",
        body: "aceito D1",
        url: "https://github.com/jusfy/x/pull/1#issuecomment-5",
        createdAt: "2026-12-14T12:00:00Z"
      }
    ];
    const ids = ["D1", "D2", "D3"];
    const ok = resolvePrDecisionStatuses({
      ids,
      lookup: { status: "ok", items: [{ id: "D1" }, { id: "D2" }] },
      comments,
      ownerLogin: "EmanuelJusfy"
    });
    expect(Object.fromEntries(ok)).toEqual({
      D1: { state: "answered", commentUrl: "https://github.com/jusfy/x/pull/1#issuecomment-5" },
      D2: { state: "open" },
      D3: { state: "closed" }
    });

    const missing = resolvePrDecisionStatuses({ ids, lookup: { status: "missing", items: [] }, comments: [], ownerLogin: "" });
    expect([...missing.values()].every((status) => status.state === "open")).toBe(true);
  });
});

describe("loadPrDecisionsView", () => {
  it("falls back to the state file when gh fails, and to it alone without login", async () => {
    const failing = async (): Promise<CommandOutput> => ({ stdout: "", stderr: "boom", exitCode: 1 });
    const state = async (): Promise<CuidarPrsDecisionLookup> => ({ status: "ok", items: [{ id: "D1" }] });

    const view = await loadPrDecisionsView(
      { repo: "jusfy-lawsuit", pr: 555, ids: ["D1", "D2"] },
      { run: failing, getLogin: async () => "emanueljusfy", readState: state }
    );
    expect(view.checkError).toBe("boom");
    expect(Object.fromEntries(view.statuses)).toEqual({ D1: { state: "open" }, D2: { state: "closed" } });

    const noLogin = await loadPrDecisionsView(
      { repo: "jusfy-lawsuit", pr: 555, ids: ["D1"] },
      { run: failing, getLogin: async () => null, readState: state }
    );
    expect(noLogin.checkError).toMatch(/login do GitHub/);
    expect(noLogin.statuses.get("D1")).toEqual({ state: "open" });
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
            decisoes: {
              desde: "2026-12-14T10:00:00Z",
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
    expect(lookup.since).toBe("2026-12-14T10:00:00Z");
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
      expect(result, testCase.label).toEqual({ status: testCase.status, items: [] });
    }
  });
});
