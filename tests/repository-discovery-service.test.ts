import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  GithubAccessibleRepository,
  RepositoryCatalogPort
} from "@/modules/settings/lib/repository-discovery-types";

const listMonitoredRepositories = vi.fn();
const ensureMonitoredRepositoriesReady = vi.fn();

vi.mock("@/modules/prs/lib/monitored-repository-repository", () => ({
  listMonitoredRepositories: (...args: unknown[]) => listMonitoredRepositories(...args),
  getMonitoredRepositoryBySlug: vi.fn(),
  insertMonitoredRepository: vi.fn(),
  deleteMonitoredRepositoryBySlug: vi.fn()
}));

vi.mock("@/modules/prs/lib/monitored-repositories-service", () => ({
  ensureMonitoredRepositoriesReady: (...args: unknown[]) => ensureMonitoredRepositoriesReady(...args)
}));

import { getRepositoryCatalog } from "@/modules/settings/lib/repository-discovery-service";

function repo(
  repository: string,
  lastAuthoredCommitAt: string | null,
  defaultBranch = "main"
): GithubAccessibleRepository {
  return { repository, defaultBranch, lastAuthoredCommitAt };
}

function fakeCatalog(accessible: GithubAccessibleRepository[]): RepositoryCatalogPort {
  return {
    listAccessibleRepositories: vi.fn().mockResolvedValue(accessible),
    getRepositoryDefaultBranch: vi.fn().mockResolvedValue(null)
  };
}

describe("getRepositoryCatalog", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    ensureMonitoredRepositoriesReady.mockResolvedValue(undefined);
  });

  it("catalog without q is top 10 union monitored", async () => {
    const accessible = Array.from({ length: 12 }, (_, index) =>
      repo(`acme/app-${index}`, `2026-01-${String(index + 1).padStart(2, "0")}T00:00:00Z`)
    );
    listMonitoredRepositories.mockResolvedValue([
      {
        id: "1",
        repository: "acme/legacy",
        defaultBranch: "master",
        sortOrder: 0,
        createdAt: new Date(),
        updatedAt: new Date()
      }
    ]);

    const result = await getRepositoryCatalog({ catalog: fakeCatalog(accessible) });

    expect(result.status).toBe("ok");
    if (result.status !== "ok") {
      return;
    }
    expect(result.repositories).toHaveLength(11);
    expect(result.repositories.some((row) => row.repository === "acme/legacy")).toBe(true);
    expect(result.repositories.some((row) => row.repository === "acme/app-0")).toBe(false);
  });

  it("enabled flag matches monitored rows", async () => {
    listMonitoredRepositories.mockResolvedValue([
      {
        id: "1",
        repository: "acme/a",
        defaultBranch: "main",
        sortOrder: 0,
        createdAt: new Date(),
        updatedAt: new Date()
      }
    ]);

    const result = await getRepositoryCatalog({
      catalog: fakeCatalog([
        repo("acme/a", "2026-02-01T00:00:00Z"),
        repo("acme/b", "2026-01-01T00:00:00Z")
      ])
    });

    expect(result.status).toBe("ok");
    if (result.status !== "ok") {
      return;
    }
    expect(result.repositories.find((row) => row.repository === "acme/a")?.enabled).toBe(true);
    expect(result.repositories.find((row) => row.repository === "acme/b")?.enabled).toBe(false);
  });

  it("empty catalog when no accessible and no monitored", async () => {
    listMonitoredRepositories.mockResolvedValue([]);
    const result = await getRepositoryCatalog({ catalog: fakeCatalog([]) });
    expect(result).toEqual({ status: "ok", repositories: [] });
  });

  it("disabled monitored outside top 10 leaves catalog", async () => {
    const accessible = Array.from({ length: 12 }, (_, index) =>
      repo(`acme/app-${index}`, `2026-01-${String(index + 1).padStart(2, "0")}T00:00:00Z`)
    );

    listMonitoredRepositories.mockResolvedValue([
      {
        id: "1",
        repository: "acme/app-0",
        defaultBranch: "main",
        sortOrder: 0,
        createdAt: new Date(),
        updatedAt: new Date()
      }
    ]);
    const withMonitored = await getRepositoryCatalog({ catalog: fakeCatalog(accessible) });
    expect(withMonitored.status).toBe("ok");
    if (withMonitored.status === "ok") {
      expect(withMonitored.repositories.some((row) => row.repository === "acme/app-0")).toBe(true);
    }

    listMonitoredRepositories.mockResolvedValue([]);
    const without = await getRepositoryCatalog({ catalog: fakeCatalog(accessible) });
    expect(without.status).toBe("ok");
    if (without.status === "ok") {
      expect(without.repositories.some((row) => row.repository === "acme/app-0")).toBe(false);
    }
  });

  it("search matches accessible slugs outside top 10", async () => {
    const accessible = Array.from({ length: 12 }, (_, index) =>
      repo(`acme/app-${index}`, `2026-01-${String(index + 1).padStart(2, "0")}T00:00:00Z`)
    );
    listMonitoredRepositories.mockResolvedValue([]);

    const result = await getRepositoryCatalog({
      q: "APP-0",
      catalog: fakeCatalog(accessible)
    });

    expect(result.status).toBe("ok");
    if (result.status !== "ok") {
      return;
    }
    expect(result.repositories).toEqual([
      expect.objectContaining({ repository: "acme/app-0", enabled: false })
    ]);
  });
});
