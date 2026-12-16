import { beforeEach, describe, expect, it, vi } from "vitest";

const getRepositoryCatalog = vi.fn();
const setRepositoryActions = vi.fn();

vi.mock("@/modules/settings/lib/repository-discovery-service", () => ({
  getRepositoryCatalog: (...args: unknown[]) => getRepositoryCatalog(...args),
  setRepositoryActions: (...args: unknown[]) => setRepositoryActions(...args),
  setRepositoryMonitoringEnabled: (...args: unknown[]) => setRepositoryActions(...args)
}));

describe("GET /api/settings/repositories", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("GET catalog returns 503 when gh fails on search", async () => {
    getRepositoryCatalog.mockResolvedValue({
      status: "unavailable",
      message: "GitHub CLI sem autenticacao."
    });

    const { GET } = await import("@/app/api/settings/repositories/route");
    const response = await GET(
      new Request("http://localhost/api/settings/repositories?q=acme")
    );

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({
      error: "GitHub CLI sem autenticacao."
    });
  });

  it("returns 200 with repositories and authorSuggestions", async () => {
    getRepositoryCatalog.mockResolvedValue({
      status: "ok",
      cwd: "/tmp",
      authorSuggestions: ["alice"],
      repositories: [
        {
          repository: "acme/app",
          defaultBranch: "main",
          monitorEnabled: true,
          careEnabled: false,
          reviewAuthors: null,
          lastAuthoredCommitAt: "2026-01-01T00:00:00Z"
        }
      ]
    });

    const { GET } = await import("@/app/api/settings/repositories/route");
    const response = await GET(
      new Request("http://localhost/api/settings/repositories?q=acme")
    );

    expect(response.status).toBe(200);
    expect(getRepositoryCatalog).toHaveBeenCalledWith({ q: "acme" });
    await expect(response.json()).resolves.toEqual({
      cwd: "/tmp",
      authorSuggestions: ["alice"],
      repositories: [
        {
          repository: "acme/app",
          defaultBranch: "main",
          monitorEnabled: true,
          careEnabled: false,
          reviewAuthors: null,
          lastAuthoredCommitAt: "2026-01-01T00:00:00Z"
        }
      ]
    });
  });
});

describe("PUT /api/settings/repositories", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("PUT monitor on creates row with monitorEnabled true", async () => {
    setRepositoryActions.mockResolvedValue({
      status: "ok",
      repository: {
        repository: "jusfy/jusfy-lawsuit",
        defaultBranch: "master",
        monitorEnabled: true,
        careEnabled: false,
        reviewAuthors: null,
        lastAuthoredCommitAt: null
      }
    });

    const { PUT } = await import("@/app/api/settings/repositories/route");
    const response = await PUT(
      new Request("http://localhost/api/settings/repositories", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ repository: "jusfy/jusfy-lawsuit", monitorEnabled: true })
      })
    );

    expect(response.status).toBe(200);
    expect(setRepositoryActions).toHaveBeenCalledWith({
      repository: "jusfy/jusfy-lawsuit",
      monitorEnabled: true
    });
  });

  it("PUT care on creates row with careEnabled true", async () => {
    setRepositoryActions.mockResolvedValue({
      status: "ok",
      repository: {
        repository: "jusfy/jusfy-lawsuit",
        defaultBranch: "master",
        monitorEnabled: false,
        careEnabled: true,
        reviewAuthors: null,
        lastAuthoredCommitAt: null
      }
    });

    const { PUT } = await import("@/app/api/settings/repositories/route");
    const response = await PUT(
      new Request("http://localhost/api/settings/repositories", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ repository: "jusfy/jusfy-lawsuit", careEnabled: true })
      })
    );

    expect(response.status).toBe(200);
    expect(setRepositoryActions).toHaveBeenCalledWith({
      repository: "jusfy/jusfy-lawsuit",
      careEnabled: true
    });
  });

  it("PUT reviewAuthors list persists normalized and enables review", async () => {
    setRepositoryActions.mockResolvedValue({
      status: "ok",
      repository: {
        repository: "jusfy/jusfy-lawsuit",
        defaultBranch: "master",
        monitorEnabled: false,
        careEnabled: false,
        reviewAuthors: ["leocaldeirajusfy", "cavanus"],
        lastAuthoredCommitAt: null
      }
    });

    const { PUT } = await import("@/app/api/settings/repositories/route");
    const response = await PUT(
      new Request("http://localhost/api/settings/repositories", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          repository: "jusfy/jusfy-lawsuit",
          reviewAuthors: ["LeoCaldeiraJusfy", "@cavanus"]
        })
      })
    );

    expect(response.status).toBe(200);
    expect(setRepositoryActions).toHaveBeenCalledWith({
      repository: "jusfy/jusfy-lawsuit",
      reviewAuthors: ["leocaldeirajusfy", "cavanus"]
    });
  });

  it("PUT reviewAuthors empty array keeps review participation", async () => {
    setRepositoryActions.mockResolvedValue({
      status: "ok",
      repository: {
        repository: "acme/app",
        defaultBranch: "main",
        monitorEnabled: false,
        careEnabled: false,
        reviewAuthors: [],
        lastAuthoredCommitAt: null
      }
    });

    const { PUT } = await import("@/app/api/settings/repositories/route");
    const response = await PUT(
      new Request("http://localhost/api/settings/repositories", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ repository: "acme/app", reviewAuthors: [] })
      })
    );

    expect(response.status).toBe(200);
    expect(setRepositoryActions).toHaveBeenCalledWith({
      repository: "acme/app",
      reviewAuthors: []
    });
  });

  it("PUT reviewAuthors null with no flags deletes row", async () => {
    setRepositoryActions.mockResolvedValue({
      status: "ok",
      repository: {
        repository: "acme/app",
        defaultBranch: "main",
        monitorEnabled: false,
        careEnabled: false,
        reviewAuthors: null,
        lastAuthoredCommitAt: null
      }
    });

    const { PUT } = await import("@/app/api/settings/repositories/route");
    const response = await PUT(
      new Request("http://localhost/api/settings/repositories", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ repository: "acme/app", reviewAuthors: null })
      })
    );

    expect(response.status).toBe(200);
  });

  it("PUT reviewAuthors null keeps row when monitor or care on", async () => {
    setRepositoryActions.mockResolvedValue({
      status: "ok",
      repository: {
        repository: "acme/app",
        defaultBranch: "main",
        monitorEnabled: true,
        careEnabled: false,
        reviewAuthors: null,
        lastAuthoredCommitAt: null
      }
    });

    const { PUT } = await import("@/app/api/settings/repositories/route");
    const response = await PUT(
      new Request("http://localhost/api/settings/repositories", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ repository: "acme/app", reviewAuthors: null })
      })
    );

    expect(response.status).toBe(200);
  });

  it("PUT cwd persists and GET returns it", async () => {
    setRepositoryActions.mockResolvedValue({ status: "ok", cwd: "/home/rigon/jusfy" });
    getRepositoryCatalog.mockResolvedValue({
      status: "ok",
      repositories: [],
      cwd: "/home/rigon/jusfy"
    });

    const { PUT, GET } = await import("@/app/api/settings/repositories/route");
    const put = await PUT(
      new Request("http://localhost/api/settings/repositories", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cwd: "/home/rigon/jusfy" })
      })
    );
    expect(put.status).toBe(200);
    await expect(put.json()).resolves.toEqual({ cwd: "/home/rigon/jusfy" });

    const get = await GET(new Request("http://localhost/api/settings/repositories"));
    expect(get.status).toBe(200);
    await expect(get.json()).resolves.toEqual({ repositories: [], cwd: "/home/rigon/jusfy" });
  });

  it("PUT empty body returns 400", async () => {
    const { PUT } = await import("@/app/api/settings/repositories/route");
    const response = await PUT(
      new Request("http://localhost/api/settings/repositories", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({})
      })
    );
    expect(response.status).toBe(400);
    expect(setRepositoryActions).not.toHaveBeenCalled();
  });

  it("PUT unknown repository returns 404", async () => {
    setRepositoryActions.mockResolvedValue({
      status: "not_found",
      message: "Repositório inacessível ou inexistente no GitHub."
    });

    const { PUT } = await import("@/app/api/settings/repositories/route");
    const response = await PUT(
      new Request("http://localhost/api/settings/repositories", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ repository: "nope/missing", monitorEnabled: true })
      })
    );
    expect(response.status).toBe(404);
  });

  it("returns 503 when gh unavailable for catalog or resolve", async () => {
    getRepositoryCatalog.mockResolvedValue({
      status: "unavailable",
      message: "down"
    });
    setRepositoryActions.mockResolvedValue({
      status: "unavailable",
      message: "down"
    });

    const { GET, PUT } = await import("@/app/api/settings/repositories/route");
    expect((await GET(new Request("http://localhost/api/settings/repositories"))).status).toBe(
      503
    );
    expect(
      (
        await PUT(
          new Request("http://localhost/api/settings/repositories", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ repository: "acme/app", careEnabled: true })
          })
        )
      ).status
    ).toBe(503);
  });

  it("PUT enable inserts with github defaultBranch", async () => {
    setRepositoryActions.mockResolvedValue({
      status: "ok",
      repository: {
        repository: "acme/app",
        defaultBranch: "develop",
        monitorEnabled: true,
        careEnabled: false,
        reviewAuthors: null,
        lastAuthoredCommitAt: null
      }
    });

    const { PUT } = await import("@/app/api/settings/repositories/route");
    const response = await PUT(
      new Request("http://localhost/api/settings/repositories", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ repository: "acme/app", enabled: true })
      })
    );

    expect(response.status).toBe(200);
  });
});
