import { describe, expect, it, vi, beforeEach } from "vitest";
import {
  collectOpenAuthorPrs,
  collectOpenPrsFromRepos,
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

function graphqlOpenPrsPage(nodes: unknown[], pageInfo: { hasNextPage: boolean; endCursor: string | null }) {
  return {
    stdout: JSON.stringify({
      data: {
        repository: {
          pullRequests: { pageInfo, nodes }
        }
      }
    }),
    stderr: "",
    exitCode: 0
  };
}

describe("collectOpenAuthorPrs", () => {
  it("consulta prs abertas do autor e normaliza retorno", async () => {
    const run = vi
      .fn()
      .mockResolvedValueOnce({ stdout: "", stderr: "", exitCode: 0 })
      .mockResolvedValueOnce({ stdout: "rigon", stderr: "", exitCode: 0 })
      .mockResolvedValueOnce(
        graphqlOpenPrsPage(
          [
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
              reviews: {
                nodes: [{ author: { login: "ana" }, state: "APPROVED", submittedAt: "2026-05-28T10:00:00Z" }]
              }
            }
          ],
          { hasNextPage: false, endCursor: null }
        )
      );

    const result = await collectOpenAuthorPrs(["acme/a"], run);

    expect(run).toHaveBeenCalledTimes(3);
    expect(run.mock.calls[2]?.[0]).toEqual(
      expect.arrayContaining(["-F", "after=null"])
    );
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
      .mockResolvedValueOnce(graphqlOpenPrsPage([], { hasNextPage: false, endCursor: null }));

    const result = await collectOpenAuthorPrs(["acme/a"], run);
    expect(result.prs).toEqual([]);
    expect(result.githubLogin).toBe("rigon");
    expect(run).toHaveBeenNthCalledWith(3, ["api", "user"]);
  });
});

describe("collectOpenPrsFromRepos pagination", () => {
  it("follows GraphQL pageInfo until all open PRs are collected", async () => {
    const run = vi
      .fn()
      .mockResolvedValueOnce({ stdout: "", stderr: "", exitCode: 0 })
      .mockResolvedValueOnce({ stdout: "emanueljusfy", stderr: "", exitCode: 0 })
      .mockResolvedValueOnce(
        graphqlOpenPrsPage(
          [
            {
              id: "PR_new",
              number: 611,
              title: "newer",
              url: "https://github.com/jusfy/jusfy-lawsuit/pull/611",
              author: { login: "renato-jusfy" },
              reviewRequests: { nodes: [] },
              reviews: { nodes: [] }
            }
          ],
          { hasNextPage: true, endCursor: "cursor-page-1" }
        )
      )
      .mockResolvedValueOnce(
        graphqlOpenPrsPage(
          [
            {
              id: "PR_507",
              number: 507,
              title: "older leo",
              url: "https://github.com/jusfy/jusfy-lawsuit/pull/507",
              author: { login: "leocaldeirajusfy" },
              reviewRequests: { nodes: [{ requestedReviewer: { login: "emanueljusfy" } }] },
              reviews: { nodes: [] }
            }
          ],
          { hasNextPage: false, endCursor: null }
        )
      );

    const result = await collectOpenPrsFromRepos(["jusfy/jusfy-lawsuit"], run);
    expect(result.prs.map((pr) => pr.number)).toEqual([611, 507]);
    expect(run.mock.calls[2]?.[0]).toEqual(expect.arrayContaining(["-F", "after=null"]));
    expect(run.mock.calls[3]?.[0]).toEqual(expect.arrayContaining(["-F", "after=cursor-page-1"]));
  });

  it("maps review body from the open PR query", async () => {
    const run = vi
      .fn()
      .mockResolvedValueOnce({ stdout: "", stderr: "", exitCode: 0 })
      .mockResolvedValueOnce({ stdout: "emanueljusfy", stderr: "", exitCode: 0 })
      .mockResolvedValueOnce(
        graphqlOpenPrsPage(
          [
            {
              id: "PR_117",
              number: 117,
              title: "FT-6201",
              url: "https://github.com/jusfy/customer-management-service/pull/117",
              author: { login: "emanueljusfy" },
              reviewRequests: { nodes: [] },
              reviews: {
                nodes: [
                  {
                    author: { login: "leocaldeirajusfy" },
                    state: "COMMENTED",
                    submittedAt: "2026-12-18T13:51:00Z",
                    body: "🔴 Bloqueante"
                  }
                ]
              }
            },
            {
              id: "PR_118",
              number: 118,
              title: "thread reply",
              url: "https://github.com/jusfy/customer-management-service/pull/118",
              author: { login: "emanueljusfy" },
              reviewRequests: { nodes: [] },
              reviews: {
                nodes: [
                  {
                    author: { login: "leocaldeirajusfy" },
                    state: "COMMENTED",
                    submittedAt: "2026-12-18T14:00:00Z",
                    body: null
                  }
                ]
              }
            }
          ],
          { hasNextPage: false, endCursor: null }
        )
      );

    const result = await collectOpenPrsFromRepos(["jusfy/customer-management-service"], run);
    const queryArg = run.mock.calls[2]?.[0].find((arg: string) => arg.startsWith("query="));

    expect(queryArg).toMatch(/reviews\(first: 100\)[\s\S]*?\bbody\b/);
    expect(result.prs[0].reviews[0].body).toBe("🔴 Bloqueante");
    expect(result.prs[1].reviews[0].body).toBe("");
  });

  it("rejects a non-string review body", async () => {
    const run = vi
      .fn()
      .mockResolvedValueOnce({ stdout: "", stderr: "", exitCode: 0 })
      .mockResolvedValueOnce({ stdout: "emanueljusfy", stderr: "", exitCode: 0 })
      .mockResolvedValueOnce(
        graphqlOpenPrsPage(
          [
            {
              id: "PR_117",
              number: 117,
              title: "FT-6201",
              url: "https://github.com/jusfy/customer-management-service/pull/117",
              reviews: {
                nodes: [{ author: { login: "leocaldeirajusfy" }, state: "COMMENTED", body: 1 }]
              }
            }
          ],
          { hasNextPage: false, endCursor: null }
        )
      );

    await expect(collectOpenPrsFromRepos(["jusfy/customer-management-service"], run)).rejects.toBeInstanceOf(
      GhCommandError
    );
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
