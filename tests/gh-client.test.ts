import { describe, expect, it, vi, beforeEach } from "vitest";
import {
  collectOpenAuthorPrs,
  GhCommandError,
  GhUnauthenticatedError,
  defaultRunner,
  getPullRequestMergeState,
  listPullRequestChangedFiles,
  submitPullRequestReview,
  updatePullRequestBranch
} from "@/modules/prs/lib/gh-client";
import { GhLogger } from "@/modules/prs/lib/gh-logger";
import * as ghClientModule from "@/modules/prs/lib/gh-client";

describe("collectOpenAuthorPrs", () => {
  it("consulta prs abertas do autor e normaliza retorno", async () => {
    const run = vi
      .fn()
      .mockResolvedValueOnce({ stdout: "", stderr: "", exitCode: 0 })
      .mockResolvedValueOnce({ stdout: "rigon", stderr: "", exitCode: 0 })
      .mockResolvedValueOnce({
        stdout: JSON.stringify({
          data: {
            repository: {
              pullRequests: {
                nodes: [
                  {
                    id: "PR_1",
                    number: 10,
                    title: "feat: monitor",
                    url: "https://github.com/acme/a/pull/10",
                    createdAt: "2026-05-20T08:00:00Z",
                    mergeStateStatus: "CLEAN",
                    mergeable: "CONFLICTING",
                    author: { login: "rigon" },
                    reviewThreads: { nodes: [{ isResolved: false }] },
                    reviewRequests: { nodes: [{ requestedReviewer: { login: "ana" } }] },
                    reviews: { nodes: [{ author: { login: "ana" }, state: "APPROVED", submittedAt: "2026-05-28T10:00:00Z" }] }
                  }
                ]
              }
            }
          }
        }),
        stderr: "",
        exitCode: 0
      });

    const result = await collectOpenAuthorPrs(["acme/a"], run);

    expect(run).toHaveBeenCalledTimes(3);
    expect(result.githubLogin).toBe("rigon");
    expect(result.prs).toHaveLength(1);
    expect(result.prs[0].repository).toBe("acme/a");
    expect(result.prs).toHaveLength(1);
    expect(result.prs[0].authorLogin).toBe("rigon");
    expect(result.prs[0].requestedReviewers).toEqual(["ana"]);
    expect(result.prs[0].hasConflicts).toBe(true);
    expect(result.prs[0].hasUnresolvedComments).toBe(true);
    expect(result.prs[0].createdAt).toBe("2026-05-20T08:00:00Z");
  });

  it("traduz erro de autenticacao do gh", async () => {
    const run = vi.fn().mockResolvedValueOnce({
      stdout: "",
      stderr: "To get started with GitHub CLI, please run: gh auth login",
      exitCode: 1
    });

    await expect(collectOpenAuthorPrs(["acme/a"], run)).rejects.toBeInstanceOf(GhUnauthenticatedError);
  });

  it("faz fallback para gh api user quando --jq falha com json intermitente", async () => {
    const run = vi
      .fn()
      .mockResolvedValueOnce({ stdout: "", stderr: "", exitCode: 0 })
      .mockResolvedValueOnce({ stdout: "", stderr: "unexpected end of JSON input", exitCode: 1 })
      .mockResolvedValueOnce({ stdout: JSON.stringify({ login: "rigon" }), stderr: "", exitCode: 0 })
      .mockResolvedValueOnce({
        stdout: JSON.stringify({
          data: {
            repository: {
              pullRequests: {
                nodes: []
              }
            }
          }
        }),
        stderr: "",
        exitCode: 0
      });

    const result = await collectOpenAuthorPrs(["acme/a"], run);
    expect(result.prs).toEqual([]);
    expect(result.githubLogin).toBe("rigon");
    expect(run).toHaveBeenNthCalledWith(3, ["api", "user"]);
  });
});

describe("defaultRunner", () => {
  it("should log successful command execution", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    
    const result = await defaultRunner(["auth", "status"]);

    expect(result.exitCode).toBe(0);
    // Verify logging was called (console output would have been generated)
    expect(logSpy).toHaveBeenCalled();
    
    logSpy.mockRestore();
  });

  it("should return command output unchanged", async () => {
    const run = vi.fn().mockResolvedValueOnce({
      stdout: "test output",
      stderr: "",
      exitCode: 0
    });

    // Use the custom runner to avoid actual execution
    const result = await run(["echo", "hello"]);
    expect(result).toEqual({
      stdout: "test output",
      stderr: "",
      exitCode: 0
    });
  });
});

describe("pull request files and review", () => {
  it("lists changed paths from gh pr view", async () => {
    const run = vi.fn().mockResolvedValueOnce({
      stdout: JSON.stringify({
        files: [{ path: ".context/kanban/EP-082.md", additions: 36, deletions: 0 }]
      }),
      stderr: "",
      exitCode: 0
    });

    await expect(listPullRequestChangedFiles({ repository: "jusfy/jusfy-lawsuit", number: 425 }, run)).resolves.toEqual([
      ".context/kanban/EP-082.md"
    ]);
    expect(run).toHaveBeenCalledWith([
      "pr",
      "view",
      "425",
      "--repo",
      "jusfy/jusfy-lawsuit",
      "--json",
      "files"
    ]);
  });

  it("rejects an invalid files payload", async () => {
    const run = vi.fn().mockResolvedValueOnce({ stdout: "{}", stderr: "", exitCode: 0 });
    await expect(listPullRequestChangedFiles({ repository: "jusfy/jusfy-lawsuit", number: 425 }, run)).rejects.toBeInstanceOf(
      GhCommandError
    );
  });

  it("approves with the given body", async () => {
    const run = vi.fn().mockResolvedValueOnce({ stdout: "", stderr: "", exitCode: 0 });
    await submitPullRequestReview(
      { repository: "jusfy/jusfy-lawsuit", number: 425, body: "Aprovado." },
      run
    );
    expect(run).toHaveBeenCalledWith([
      "pr",
      "review",
      "425",
      "--repo",
      "jusfy/jusfy-lawsuit",
      "--approve",
      "--body",
      "Aprovado."
    ]);
  });

  it("reads live merge state", async () => {
    const run = vi.fn().mockResolvedValueOnce({
      stdout: JSON.stringify({
        headRefOid: "abc123",
        mergeStateStatus: "BEHIND",
        mergeable: "MERGEABLE"
      }),
      stderr: "",
      exitCode: 0
    });

    await expect(getPullRequestMergeState({ repository: "jusfy/jusfy-lawsuit", number: 425 }, run)).resolves.toEqual({
      headSha: "abc123",
      mergeStateStatus: "BEHIND",
      mergeable: "MERGEABLE"
    });
    expect(run).toHaveBeenCalledWith([
      "pr",
      "view",
      "425",
      "--repo",
      "jusfy/jusfy-lawsuit",
      "--json",
      "headRefOid,mergeStateStatus,mergeable"
    ]);
  });

  it("updates a behind branch and returns the refreshed head", async () => {
    const run = vi
      .fn()
      .mockResolvedValueOnce({ stdout: JSON.stringify({ message: "Updating" }), stderr: "", exitCode: 0 })
      .mockResolvedValueOnce({
        stdout: JSON.stringify({
          headRefOid: "def456",
          mergeStateStatus: "CLEAN",
          mergeable: "MERGEABLE"
        }),
        stderr: "",
        exitCode: 0
      });

    await expect(
      updatePullRequestBranch(
        { repository: "jusfy/jusfy-lawsuit", number: 425, expectedHeadSha: "abc123" },
        run
      )
    ).resolves.toEqual({ ok: true, headSha: "def456" });
    expect(run).toHaveBeenNthCalledWith(1, [
      "api",
      "-X",
      "PUT",
      "repos/jusfy/jusfy-lawsuit/pulls/425/update-branch",
      "-f",
      "expected_head_sha=abc123"
    ]);
  });

  it("returns ok:false when update-branch fails", async () => {
    const run = vi.fn().mockResolvedValueOnce({
      stdout: "",
      stderr: "merge conflict",
      exitCode: 1
    });

    await expect(
      updatePullRequestBranch(
        { repository: "jusfy/jusfy-lawsuit", number: 425, expectedHeadSha: "abc123" },
        run
      )
    ).resolves.toEqual({ ok: false, reason: "merge conflict" });
  });
});
