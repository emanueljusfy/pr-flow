import { afterEach, describe, expect, it, vi } from "vitest";
import { commentCareJiraCard } from "@/modules/pr-care/lib/jira";
import { commentCareCard, type CommentCareCardDeps } from "@/modules/pr-care/lib/jira-comment-service";
import { saveCareState } from "@/modules/pr-care/lib/repository";
import type { CarePrState } from "@/modules/pr-care/lib/domain";
import { withAiReviewTestDb } from "./pr-ai-review-test-db";
import { careState } from "./pr-care-fixtures";

const writeSystemLog = vi.fn();
vi.mock("@/modules/observability/lib/system-logger", () => ({
  writeSystemLogFireAndForget: (...args: unknown[]) => writeSystemLog(...args)
}));
const jiraFetch = vi.fn();
vi.mock("@/modules/jira/lib/jira-client", () => ({ jiraFetch: (...args: unknown[]) => jiraFetch(...args) }));
vi.mock("@/modules/jira/lib/jira-config", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/modules/jira/lib/jira-config")>()),
  isJiraConfigured: () => true
}));

const BODY = {
  repo: "jusfy-lawsuit",
  pr: 685,
  ft: "FT-6161",
  decisionId: "d2",
  body: "Risco aceito: X\n\nPor quê: Y"
};

const PR_STATE: CarePrState = {
  threads: {},
  conversation: {},
  ft: "FT-6161",
  decisions: { items: [{ id: "D2", what: "Registrar aceite do risco" }], since: null, remindedOn: null, lastId: 2 }
};

function harness(overrides: Partial<CommentCareCardDeps> = {}, state: CarePrState | null = PR_STATE) {
  const posted: unknown[] = [];
  const deps: CommentCareCardDeps = {
    jiraConfigured: () => true,
    loadState: async (key) => (key === "jusfy-lawsuit#685" ? state : null),
    postComment: async (comment) => {
      posted.push(comment);
      return "10042";
    },
    ...overrides
  };
  return { deps, posted };
}

describe("PR care Jira comment service", () => {
  it("comments on the PR's card for a known decision and links the comment", async () => {
    const { deps, posted } = harness();
    const result = await commentCareCard(BODY, deps);
    expect(result).toEqual({
      ok: true,
      key: "FT-6161",
      commentId: "10042",
      url: "https://jusfy.atlassian.net/browse/FT-6161?focusedCommentId=10042"
    });
    expect(posted).toEqual([
      {
        ft: "FT-6161",
        body: BODY.body,
        origin: expect.stringContaining("decisão D2 do PR https://github.com/jusfy/jusfy-lawsuit/pull/685")
      }
    ]);
  });

  it("links the card when Jira does not return a comment id", async () => {
    const { deps } = harness({ postComment: async () => undefined });
    expect(await commentCareCard(BODY, deps)).toEqual({ ok: true, key: "FT-6161", url: "https://jusfy.atlassian.net/browse/FT-6161" });
  });

  it("refuses a bad body, an unknown decision, another card and a missing Jira without posting", async () => {
    const { deps, posted } = harness();
    for (const bad of [
      { ...BODY, extra: 1 },
      { ...BODY, ft: "ft-1" },
      { ...BODY, ft: "FT-1; rm" },
      { ...BODY, decisionId: "X1" },
      { ...BODY, pr: 0 },
      { ...BODY, pr: "685" },
      { ...BODY, body: "   " },
      { ...BODY, repo: "" },
      null
    ]) {
      expect(await commentCareCard(bad, deps)).toMatchObject({ ok: false, code: "invalid" });
    }
    expect(await commentCareCard({ ...BODY, decisionId: "D3" }, deps)).toMatchObject({ ok: false, code: "unknown_decision" });
    expect(await commentCareCard({ ...BODY, pr: 999 }, deps)).toMatchObject({ ok: false, code: "unknown_decision" });
    expect(await commentCareCard(BODY, harness({}, { ...PR_STATE, closed: true }).deps)).toMatchObject({
      ok: false,
      code: "unknown_decision"
    });
    expect(await commentCareCard({ ...BODY, ft: "FT-1" }, deps)).toMatchObject({ ok: false, code: "wrong_card" });
    expect(await commentCareCard(BODY, { ...deps, jiraConfigured: () => false })).toMatchObject({ ok: false, code: "jira_off" });
    expect(posted).toEqual([]);
  });

  it("reports a Jira failure", async () => {
    const { deps } = harness({
      postComment: async () => {
        throw new Error("403 sem permissão");
      }
    });
    expect(await commentCareCard(BODY, deps)).toMatchObject({ ok: false, code: "jira_failed", error: expect.stringContaining("403 sem permissão") });
  });

  it("posts the comment as ADF paragraphs with the origin last", async () => {
    const calls: Array<{ path: string; body: unknown }> = [];
    const fetchJira = (async (path: string, init?: { body?: string }) => {
      calls.push({ path, body: init?.body ? JSON.parse(init.body) : undefined });
      return { id: "77" };
    }) as never;
    const id = await commentCareJiraCard({ ft: "FT-6161", body: "A\n\nB", origin: "Origem" }, fetchJira);
    expect(id).toBe("77");
    expect(calls[0].path).toBe("/issue/FT-6161/comment");
    const doc = (calls[0].body as { body: { content: Array<{ content: Array<{ text: string }> }> } }).body;
    expect(doc.content.map((node) => node.content[0].text)).toEqual(["A", "B", "Origem"]);
  });
});

describe("POST /api/prs/care/jira-comment", () => {
  afterEach(() => {
    jiraFetch.mockReset();
    writeSystemLog.mockReset();
  });

  const post = (body: unknown) =>
    new Request("http://localhost/api/prs/care/jira-comment", {
      method: "POST",
      body: typeof body === "string" ? body : JSON.stringify(body)
    });

  async function withState(run: () => Promise<void>) {
    await withAiReviewTestDb(async () => {
      await saveCareState(careState({ "jusfy-lawsuit#685": PR_STATE }));
      await run();
    });
  }

  it("answers 400 to an invalid body", async () => {
    const { POST } = await import("@/app/api/prs/care/jira-comment/route");
    expect((await POST(post("not json"))).status).toBe(400);
    const response = await POST(post({ ...BODY, decisionId: "nope" }));
    expect(response.status).toBe(400);
    expect((await response.json()).error).toContain("decisionId");
    expect(jiraFetch).not.toHaveBeenCalled();
  });

  it("answers 201 with the comment link", async () => {
    await withState(async () => {
      jiraFetch.mockResolvedValueOnce({ id: "10042" });
      const { POST } = await import("@/app/api/prs/care/jira-comment/route");
      const response = await POST(post(BODY));
      expect(response.status).toBe(201);
      expect(await response.json()).toEqual({
        key: "FT-6161",
        commentId: "10042",
        url: "https://jusfy.atlassian.net/browse/FT-6161?focusedCommentId=10042"
      });
      expect(jiraFetch).toHaveBeenCalledWith("/issue/FT-6161/comment", expect.objectContaining({ method: "POST" }));
    });
  });

  it("answers 409 to an unknown decision and 502 with a log when Jira fails", async () => {
    await withState(async () => {
      const { POST } = await import("@/app/api/prs/care/jira-comment/route");
      expect((await POST(post({ ...BODY, decisionId: "D9" }))).status).toBe(409);
      expect(jiraFetch).not.toHaveBeenCalled();

      jiraFetch.mockRejectedValueOnce(new Error("500 Jira fora"));
      const response = await POST(post(BODY));
      expect(response.status).toBe(502);
      expect((await response.json()).error).toContain("500 Jira fora");
      expect(writeSystemLog).toHaveBeenCalledWith(expect.objectContaining({ level: "error", source: "cron:pr-care" }));
    });
  });
});
