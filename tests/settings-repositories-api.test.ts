import { beforeEach, describe, expect, it, vi } from "vitest";

const getRepositoryCatalog = vi.fn();
const setRepositoryMonitoringEnabled = vi.fn();

vi.mock("@/modules/settings/lib/repository-discovery-service", () => ({
  getRepositoryCatalog: (...args: unknown[]) => getRepositoryCatalog(...args),
  setRepositoryMonitoringEnabled: (...args: unknown[]) => setRepositoryMonitoringEnabled(...args)
}));

describe("GET /api/settings/repositories", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("GET catalog returns 503 when gh fails", async () => {
    getRepositoryCatalog.mockResolvedValue({
      status: "unavailable",
      message: "GitHub CLI sem autenticacao."
    });

    const { GET } = await import("@/app/api/settings/repositories/route");
    const response = await GET(new Request("http://localhost/api/settings/repositories"));

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({
      error: "GitHub CLI sem autenticacao."
    });
  });

  it("returns 200 with repositories", async () => {
    getRepositoryCatalog.mockResolvedValue({
      status: "ok",
      repositories: [
        {
          repository: "acme/app",
          defaultBranch: "main",
          enabled: true,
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
      repositories: [
        {
          repository: "acme/app",
          defaultBranch: "main",
          enabled: true,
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

  it("PUT enable inserts with github defaultBranch", async () => {
    setRepositoryMonitoringEnabled.mockResolvedValue({
      status: "ok",
      repository: {
        repository: "acme/app",
        defaultBranch: "develop",
        enabled: true,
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
    expect(setRepositoryMonitoringEnabled).toHaveBeenCalledWith({
      repository: "acme/app",
      enabled: true
    });
    await expect(response.json()).resolves.toEqual({
      repository: {
        repository: "acme/app",
        defaultBranch: "develop",
        enabled: true,
        lastAuthoredCommitAt: null
      }
    });
  });

  it("PUT disable deletes monitored row", async () => {
    setRepositoryMonitoringEnabled.mockResolvedValue({
      status: "ok",
      repository: {
        repository: "acme/app",
        defaultBranch: "main",
        enabled: false,
        lastAuthoredCommitAt: null
      }
    });

    const { PUT } = await import("@/app/api/settings/repositories/route");
    const response = await PUT(
      new Request("http://localhost/api/settings/repositories", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ repository: "acme/app", enabled: false })
      })
    );

    expect(response.status).toBe(200);
    expect(setRepositoryMonitoringEnabled).toHaveBeenCalledWith({
      repository: "acme/app",
      enabled: false
    });
  });

  it("PUT enable rejects inaccessible slug", async () => {
    const { PUT } = await import("@/app/api/settings/repositories/route");

    setRepositoryMonitoringEnabled.mockResolvedValue({
      status: "not_found",
      message: "Repositório inacessível ou inexistente no GitHub."
    });

    for (const repository of ["nope/missing", "other/private"]) {
      const response = await PUT(
        new Request("http://localhost/api/settings/repositories", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ repository, enabled: true })
        })
      );
      expect(response.status).toBe(404);
    }

    setRepositoryMonitoringEnabled.mockResolvedValue({
      status: "ok",
      repository: {
        repository: "acme/app",
        defaultBranch: "main",
        enabled: true,
        lastAuthoredCommitAt: null
      }
    });

    const ok = await PUT(
      new Request("http://localhost/api/settings/repositories", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ repository: "acme/app", enabled: true })
      })
    );
    expect(ok.status).toBe(200);
  });

  it("returns 400 for invalid body", async () => {
    const { PUT } = await import("@/app/api/settings/repositories/route");
    const response = await PUT(
      new Request("http://localhost/api/settings/repositories", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ repository: "not-a-slug", enabled: true })
      })
    );

    expect(response.status).toBe(400);
    expect(setRepositoryMonitoringEnabled).not.toHaveBeenCalled();
  });
});
