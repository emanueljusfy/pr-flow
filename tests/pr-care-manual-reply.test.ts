import { afterEach, describe, expect, it, vi } from "vitest";
import { resetCareAgentLocksForTests, tryAcquireCareAgentLock } from "@/modules/pr-care/lib/agent-lock";
import { postCareManualReply, type CareManualReplyDeps } from "@/modules/pr-care/lib/manual-reply";
import type { CommandOutput } from "@/modules/prs/lib/gh-client";
import type { CareRawPr, CareState } from "@/modules/pr-care/lib/domain";
import {
  AUTHOR,
  COMMENT_LINK,
  KEY,
  NOW,
  OLD_AT,
  PR_URL,
  REPO,
  THREAD_LINK,
  draft,
  feedback,
  manualItem,
  rawPr,
  stateWith
} from "./pr-care-manual-fixtures";

const REPLY_TEXT = "Rodei o ANALYZE no stg e deu certo.";
const OK: CommandOutput = { exitCode: 0, stdout: "", stderr: "" };

type Gh = {
  overview?: { state: string; author?: string };
  overviewFailure?: CommandOutput;
  commentStdout?: string;
  replyStdout?: string;
  rereview?: CommandOutput;
  failComment?: boolean;
};

/** Fake `gh` that records every call and answers like the real CLI for the calls the reply makes. */
function fakeGh(options: Gh = {}) {
  const calls: string[][] = [];
  const run = vi.fn(async (args: string[]): Promise<CommandOutput> => {
    calls.push(args);
    if (args[0] === "pr" && args[1] === "view") {
      if (options.overviewFailure) {
        return options.overviewFailure;
      }
      const overview = options.overview ?? { state: "OPEN", author: AUTHOR };
      return {
        exitCode: 0,
        stdout: JSON.stringify({ state: overview.state, author: { login: overview.author ?? AUTHOR }, url: PR_URL }),
        stderr: ""
      };
    }
    if (args[0] === "pr" && args[1] === "comment") {
      if (options.failComment) {
        return { exitCode: 1, stdout: "", stderr: "boom" };
      }
      return { exitCode: 0, stdout: `${options.commentStdout ?? `${PR_URL}#issuecomment-900`}\n`, stderr: "" };
    }
    if (args[0] === "api" && args.some((arg) => arg.endsWith("/replies"))) {
      return { exitCode: 0, stdout: JSON.stringify({ html_url: options.replyStdout ?? `${PR_URL}#discussion_r901` }), stderr: "" };
    }
    if (args[0] === "api" && args.some((arg) => arg.endsWith("/requested_reviewers"))) {
      return options.rereview ?? OK;
    }
    return { exitCode: 1, stdout: "", stderr: `comando inesperado: ${args.join(" ")}` };
  });
  const posted = () => calls.filter((args) => (args[0] === "pr" && args[1] === "comment") || (args[0] === "api" && args.includes("POST")));
  return { run, calls, posted };
}

function raw(overrides: Partial<CareRawPr> = {}): CareRawPr {
  return { ...rawPr(), ...overrides } as CareRawPr;
}

function replyDeps(state: CareState, gh: ReturnType<typeof fakeGh>, extra: Partial<CareManualReplyDeps> = {}) {
  const saveState = vi.fn<(state: CareState, scope: { keys: string[]; global: boolean }) => Promise<void>>(async () => {});
  const deps: CareManualReplyDeps = {
    now: () => NOW,
    run: gh.run,
    getLogin: async () => AUTHOR,
    loadState: async () => state,
    saveState,
    collectOne: async () => raw(),
    ...extra
  };
  return { deps, saveState };
}

const readyItem = (extra: Parameters<typeof manualItem>[0] = {}) =>
  manualItem({ link: COMMENT_LINK, feedback: feedback(), draft: draft(), ...extra });

const body = { repo: REPO, pr: 256, id: "D1", text: REPLY_TEXT };

afterEach(() => {
  resetCareAgentLocksForTests();
});

describe("postCareManualReply", () => {
  it("posts the edited draft and returns the reply url", async () => {
    const gh = fakeGh();
    const { deps, saveState } = replyDeps(stateWith([readyItem()]), gh);
    const result = await postCareManualReply({ ...body, text: "Texto editado pelo Emanuel." }, deps);
    expect(result).toEqual({ ok: true, replyUrl: `${PR_URL}#issuecomment-900`, rereview: [] });
    const comment = gh.calls.find((args) => args[0] === "pr" && args[1] === "comment");
    expect(comment?.join(" ")).toContain("Texto editado pelo Emanuel.");
    expect(saveState).toHaveBeenCalledTimes(1);
  });

  it("replies in the review thread or comments with the link", async () => {
    const thread = fakeGh();
    await postCareManualReply(body, replyDeps(stateWith([readyItem({ link: THREAD_LINK })]), thread).deps);
    expect(thread.calls).toContainEqual([
      "api",
      "-X",
      "POST",
      `repos/jusfy/${REPO}/pulls/256/comments/100/replies`,
      "-f",
      `body=${REPLY_TEXT}`
    ]);

    const comment = fakeGh();
    const withLink = await postCareManualReply(body, replyDeps(stateWith([readyItem({ link: COMMENT_LINK })]), comment).deps);
    expect(withLink.ok).toBe(true);
    const commentArgs = comment.calls.find((args) => args[1] === "comment")?.join(" ") ?? "";
    expect(commentArgs).toContain(`[comentário](${COMMENT_LINK})`);

    const bare = fakeGh();
    await postCareManualReply(body, replyDeps(stateWith([readyItem({ link: undefined })]), bare).deps);
    const bareArgs = bare.calls.find((args) => args[1] === "comment")?.join(" ") ?? "";
    expect(bareArgs).toContain(REPLY_TEXT);
    expect(bareArgs).not.toContain("[comentário]");
  });

  it("re-requests review only from a human who reviewed and is not asked", async () => {
    const reviewed = { reviewSubmittedAt: { leocaldeirajusfy: "2026-12-17T10:00:00Z" }, requestedReviewers: [] };
    const asked = { reviewSubmittedAt: { leocaldeirajusfy: "2026-12-17T10:00:00Z" }, requestedReviewers: ["leocaldeirajusfy"] };
    const notReviewed = { reviewSubmittedAt: {}, requestedReviewers: [] };

    const once = async (item: Parameters<typeof manualItem>[0], rawPrValue: Partial<CareRawPr>) => {
      const gh = fakeGh();
      const result = await postCareManualReply(
        body,
        replyDeps(stateWith([readyItem(item)]), gh, { collectOne: async () => raw(rawPrValue) }).deps
      );
      const requested = gh.calls.some((args) => args.some((arg) => arg.endsWith("/requested_reviewers")));
      return { result, requested };
    };

    const yes = await once({}, reviewed);
    expect(yes.result).toMatchObject({ ok: true, rereview: ["leocaldeirajusfy"] });
    expect(yes.requested).toBe(true);

    const stillAsked = await once({}, asked);
    expect(stillAsked.result).toMatchObject({ rereview: [] });
    expect(stillAsked.requested).toBe(false);

    const bot = await once({ requestedBy: "github-actions[bot]" }, reviewed);
    expect(bot.result).toMatchObject({ rereview: [] });
    expect(bot.requested).toBe(false);

    const noRequester = await once({ requestedBy: undefined }, reviewed);
    expect(noRequester.result).toMatchObject({ rereview: [] });

    const neverReviewed = await once({}, notReviewed);
    expect(neverReviewed.result).toMatchObject({ rereview: [] });
    expect(neverReviewed.requested).toBe(false);
  });

  it("keeps the reply and settles when the re-request fails", async () => {
    const gh = fakeGh({ rereview: { exitCode: 1, stdout: "", stderr: "Resource not accessible" } });
    const { deps, saveState } = replyDeps(stateWith([readyItem()]), gh, {
      collectOne: async () => raw({ reviewSubmittedAt: { leocaldeirajusfy: "2026-12-17T10:00:00Z" }, requestedReviewers: [] })
    });
    const result = await postCareManualReply(body, deps);
    expect(result).toMatchObject({ ok: true, replyUrl: `${PR_URL}#issuecomment-900`, rereview: [] });
    expect((result as { rereviewError?: string }).rereviewError).toContain("Resource not accessible");
    const next = saveState.mock.calls[0]?.[0] as unknown as CareState;
    expect(next.prs[KEY]?.settled?.[0]?.id).toBe("D1");
  });

  it("settles the item with the reply url", async () => {
    const gh = fakeGh();
    const { deps, saveState } = replyDeps(stateWith([readyItem()]), gh);
    await postCareManualReply(body, deps);
    const [next, scope] = saveState.mock.calls[0] as unknown as [CareState, { keys: string[]; global: boolean }];
    expect(scope).toEqual({ keys: [KEY], global: false });
    expect(next.prs[KEY]?.decisions).toBeUndefined();
    expect(next.prs[KEY]?.settled).toEqual([
      {
        id: "D1",
        action: "done",
        what: "Rodar ANALYZE no banco de stg",
        text: REPLY_TEXT,
        link: COMMENT_LINK,
        commentUrl: `${PR_URL}#issuecomment-900`,
        at: NOW.toISOString()
      }
    ]);
  });

  it("answers no_draft and invalid for an empty text", async () => {
    const gh = fakeGh();
    expect(await postCareManualReply(body, replyDeps(stateWith([manualItem({ feedback: feedback() })]), gh).deps)).toMatchObject({
      ok: false,
      code: "no_draft"
    });
    expect(
      await postCareManualReply(
        body,
        replyDeps(stateWith([readyItem({ draft: draft({ status: "missing" }) })]), gh).deps
      )
    ).toMatchObject({ ok: false, code: "no_draft" });
    expect(
      await postCareManualReply(
        body,
        replyDeps(stateWith([readyItem({ draft: draft({ feedbackAt: OLD_AT }) })]), gh).deps
      )
    ).toMatchObject({ ok: false, code: "no_draft" });
    expect(await postCareManualReply({ ...body, text: "   " }, replyDeps(stateWith([readyItem()]), gh).deps)).toMatchObject({
      ok: false,
      code: "invalid"
    });
    expect(gh.calls).toEqual([]);
  });

  it("posts nothing when the PR is not open or the login is not the author", async () => {
    const merged = fakeGh({ overview: { state: "MERGED" } });
    expect(await postCareManualReply(body, replyDeps(stateWith([readyItem()]), merged).deps)).toMatchObject({
      ok: false,
      code: "not_open"
    });
    expect(merged.posted()).toEqual([]);

    const other = fakeGh({ overview: { state: "OPEN", author: "leocaldeirajusfy" } });
    expect(await postCareManualReply(body, replyDeps(stateWith([readyItem()]), other).deps)).toMatchObject({
      ok: false,
      code: "not_author"
    });
    expect(other.posted()).toEqual([]);
  });

  it("keeps the item open with its draft when gh fails", async () => {
    const gh = fakeGh({ failComment: true });
    const { deps, saveState } = replyDeps(stateWith([readyItem()]), gh);
    const result = await postCareManualReply(body, deps);
    expect(result).toMatchObject({ ok: false, code: "gh_failed" });
    expect(saveState).not.toHaveBeenCalled();
  });

  it("answers unauthenticated and no_login without posting", async () => {
    const noLogin = fakeGh();
    expect(
      await postCareManualReply(body, replyDeps(stateWith([readyItem()]), noLogin, { getLogin: async () => null }).deps)
    ).toMatchObject({ ok: false, code: "no_login" });
    expect(noLogin.calls).toEqual([]);

    const unauth = fakeGh({ overviewFailure: { exitCode: 1, stdout: "", stderr: "To get started with GitHub CLI, please run: gh auth login" } });
    expect(await postCareManualReply(body, replyDeps(stateWith([readyItem()]), unauth).deps)).toMatchObject({
      ok: false,
      code: "unauthenticated"
    });
    expect(unauth.posted()).toEqual([]);
  });

  it("answers busy and posts nothing while the PR agent lock is held", async () => {
    const release = tryAcquireCareAgentLock(KEY);
    expect(release).not.toBeNull();
    const gh = fakeGh();
    const result = await postCareManualReply(body, replyDeps(stateWith([readyItem()]), gh).deps);
    expect(result).toMatchObject({ ok: false, code: "busy" });
    expect(gh.calls).toEqual([]);
    release?.();
  });

  it("answers unknown_item for an item that is not open", async () => {
    const gh = fakeGh();
    expect(await postCareManualReply(body, replyDeps(stateWith([]), gh).deps)).toMatchObject({
      ok: false,
      code: "unknown_item"
    });
    expect(gh.calls).toEqual([]);
  });
});
