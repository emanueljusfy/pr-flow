import { beforeEach, describe, expect, it, vi } from "vitest";

const searchRepositoryUsers = vi.fn();

vi.mock("@/modules/settings/lib/gh-repository-users", () => ({
  searchRepositoryUsers: (...args: unknown[]) => searchRepositoryUsers(...args)
}));

async function get(query: string) {
  const { GET } = await import("@/app/api/settings/repositories/authors/route");
  return GET(new Request(`http://localhost/api/settings/repositories/authors${query}`));
}

describe("GET /api/settings/repositories/authors", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns the users found for the repo", async () => {
    searchRepositoryUsers.mockResolvedValue([{ login: "felipegmotta", name: null }]);

    const response = await get("?repository=acme/app&q=fe");

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      users: [{ login: "felipegmotta", name: null }]
    });
    expect(searchRepositoryUsers).toHaveBeenCalledWith("acme/app", "fe");
  });

  it("rejects a missing query or an invalid repository", async () => {
    expect((await get("?repository=acme/app")).status).toBe(400);
    expect((await get("?repository=nope&q=fe")).status).toBe(400);
    expect(searchRepositoryUsers).not.toHaveBeenCalled();
  });

  it("returns 503 when gh fails", async () => {
    searchRepositoryUsers.mockRejectedValue(new Error("GitHub CLI sem autenticacao."));

    const response = await get("?repository=acme/app&q=fe");

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({ error: "GitHub CLI sem autenticacao." });
  });
});
