import { describe, expect, it, vi } from "vitest";
import { GhCommandError, GhUnauthenticatedError } from "@/modules/prs/lib/gh-client";
import { searchRepositoryUsers } from "@/modules/settings/lib/gh-repository-users";

function ok(body: unknown) {
  return { stdout: JSON.stringify(body), stderr: "", exitCode: 0 };
}

describe("searchRepositoryUsers", () => {
  it("queries mentionable users of the repo and normalizes logins", async () => {
    const run = vi.fn().mockResolvedValue(
      ok({
        data: {
          repository: {
            mentionableUsers: {
              nodes: [{ login: "FelipeGMotta", name: null }, null, { login: "leo", name: " Leo C " }]
            }
          }
        }
      })
    );

    const users = await searchRepositoryUsers("acme/app", " @fe ", run);

    expect(users).toEqual([
      { login: "felipegmotta", name: null },
      { login: "leo", name: "Leo C" }
    ]);
    const args = run.mock.calls[0][0] as string[];
    expect(args).toEqual(expect.arrayContaining(["owner=acme", "name=app", "q=fe"]));
  });

  it("skips the call for an empty query", async () => {
    const run = vi.fn();
    await expect(searchRepositoryUsers("acme/app", "  ", run)).resolves.toEqual([]);
    expect(run).not.toHaveBeenCalled();
  });

  it("returns an empty list when the repository is not visible", async () => {
    const run = vi.fn().mockResolvedValue(ok({ data: { repository: null } }));
    await expect(searchRepositoryUsers("acme/app", "fe", run)).resolves.toEqual([]);
  });

  it("maps gh failures to typed errors", async () => {
    const unauthenticated = vi
      .fn()
      .mockResolvedValue({ stdout: "", stderr: "run gh auth login", exitCode: 1 });
    await expect(searchRepositoryUsers("acme/app", "fe", unauthenticated)).rejects.toBeInstanceOf(
      GhUnauthenticatedError
    );

    const broken = vi.fn().mockResolvedValue({ stdout: "not json", stderr: "", exitCode: 0 });
    await expect(searchRepositoryUsers("acme/app", "fe", broken)).rejects.toBeInstanceOf(
      GhCommandError
    );
  });
});
