import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  GithubAccessibleRepository,
  RepositoryCatalogPort
} from "@/modules/settings/lib/repository-discovery-types";

const listMonitoredRepositories = vi.fn();
const getMonitoredRepositoryBySlug = vi.fn();
const insertMonitoredRepository = vi.fn();
const updateMonitoredRepository = vi.fn();
const deleteMonitoredRepositoryBySlug = vi.fn();
const ensureMonitoredRepositoriesReady = vi.fn();
const getAiReviewConfig = vi.fn();
const updateAiReviewConfig = vi.fn();

vi.mock("@/modules/prs/lib/monitored-repository-repository", () => ({
  listMonitoredRepositories: (...args: unknown[]) => listMonitoredRepositories(...args),
  getMonitoredRepositoryBySlug: (...args: unknown[]) => getMonitoredRepositoryBySlug(...args),
  insertMonitoredRepository: (...args: unknown[]) => insertMonitoredRepository(...args),
  updateMonitoredRepository: (...args: unknown[]) => updateMonitoredRepository(...args),
  deleteMonitoredRepositoryBySlug: (...args: unknown[]) => deleteMonitoredRepositoryBySlug(...args)
}));

vi.mock("@/modules/prs/lib/monitored-repositories-service", () => ({
  ensureMonitoredRepositoriesReady: (...args: unknown[]) => ensureMonitoredRepositoriesReady(...args)
}));

vi.mock("@/modules/pr-ai-review/lib/repository", () => ({
  getAiReviewConfig: (...args: unknown[]) => getAiReviewConfig(...args),
  updateAiReviewConfig: (...args: unknown[]) => updateAiReviewConfig(...args)
}));

import {
  getRepositoryCatalog,
  setRepositoryMonitoringEnabled
} from "@/modules/settings/lib/repository-discovery-service";

function repo(
  repository: string,
  lastAuthoredCommitAt: string | null,
  defaultBranch = "main"
): GithubAccessibleRepository {
  return { repository, defaultBranch, lastAuthoredCommitAt };
}

function fakeCatalog(
  accessible: GithubAccessibleRepository[],
  overrides: Partial<RepositoryCatalogPort> = {}
): RepositoryCatalogPort {
  return {
    listAccessibleRepositories: vi.fn().mockResolvedValue(accessible),
    searchRepositories: vi.fn().mockImplementation(async (query: string) => {
      const needle = query.trim().toLowerCase();
      return accessible.filter((row) => row.repository.toLowerCase().includes(needle));
    }),
    getRepositoryDefaultBranch: vi.fn().mockResolvedValue(null),
    resolveRepository: vi.fn().mockResolvedValue(null),
    ...overrides
  };
}


function monitoredRow(repository: string, overrides: Record<string, unknown> = {}) {
  return {
    id: "1",
    repository,
    defaultBranch: "main",
    sortOrder: 0,
    monitorEnabled: true,
    careEnabled: false,
    reviewAuthors: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides
  };
}

describe("getRepositoryCatalog", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    ensureMonitoredRepositoriesReady.mockResolvedValue(undefined);
    getAiReviewConfig.mockResolvedValue({ cwd: null });
    updateAiReviewConfig.mockImplementation(async (patch: { cwd?: string | null }) => ({
      cwd: patch.cwd ?? null
    }));
  });

  it("catalog without q returns only configured repos and skips GitHub", async () => {
    const catalog = fakeCatalog([
      repo("acme/app-0", "2026-01-01T00:00:00Z"),
      repo("acme/app-1", "2026-01-02T00:00:00Z")
    ]);
    listMonitoredRepositories.mockResolvedValue([
      monitoredRow("acme/legacy", {
        defaultBranch: "master",
        reviewAuthors: ["emanueljusfy", "cavanus"]
      }),
      monitoredRow("acme/app-0", { reviewAuthors: ["cavanus"] })
    ]);

    const result = await getRepositoryCatalog({ catalog });

    expect(result.status).toBe("ok");
    if (result.status !== "ok") {
      return;
    }
    expect(catalog.listAccessibleRepositories).not.toHaveBeenCalled();
    expect(catalog.searchRepositories).not.toHaveBeenCalled();
    expect(result.repositories).toEqual([
      expect.objectContaining({
        repository: "acme/app-0",
        monitorEnabled: true,
        lastAuthoredCommitAt: null
      }),
      expect.objectContaining({
        repository: "acme/legacy",
        defaultBranch: "master",
        lastAuthoredCommitAt: null
      })
    ]);
    expect(result.authorSuggestions).toEqual(["cavanus", "emanueljusfy"]);
  });

  it("enabled flag matches monitored rows", async () => {
    listMonitoredRepositories.mockResolvedValue([
      monitoredRow("acme/a", { defaultBranch: "main" })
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
    expect(result.repositories).toHaveLength(1);
    expect(result.repositories.find((row) => row.repository === "acme/a")?.monitorEnabled).toBe(true);
    expect(result.repositories.find((row) => row.repository === "acme/b")).toBeUndefined();
  });

  it("empty catalog when no configured repos", async () => {
    listMonitoredRepositories.mockResolvedValue([]);
    const catalog = fakeCatalog([repo("acme/app", "2026-01-01T00:00:00Z")]);
    const result = await getRepositoryCatalog({ catalog });
    expect(result).toEqual({
      status: "ok",
      repositories: [],
      cwd: null,
      authorSuggestions: []
    });
    expect(catalog.listAccessibleRepositories).not.toHaveBeenCalled();
  });

  it("removing configured repo leaves it out of open catalog", async () => {
    listMonitoredRepositories.mockResolvedValue([
      monitoredRow("acme/app-0", { defaultBranch: "main" })
    ]);
    const withMonitored = await getRepositoryCatalog({ catalog: fakeCatalog([]) });
    expect(withMonitored.status).toBe("ok");
    if (withMonitored.status === "ok") {
      expect(withMonitored.repositories.some((row) => row.repository === "acme/app-0")).toBe(true);
    }

    listMonitoredRepositories.mockResolvedValue([]);
    const without = await getRepositoryCatalog({ catalog: fakeCatalog([]) });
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
      expect.objectContaining({ repository: "acme/app-0", monitorEnabled: false, careEnabled: false, reviewAuthors: null })
    ]);
  });

  it("search includes GitHub hits missing from viewer.repositories", async () => {
    listMonitoredRepositories.mockResolvedValue([]);
    const searchRepositories = vi
      .fn()
      .mockResolvedValue([repo("jusfy/lilsuit", null)]);

    const result = await getRepositoryCatalog({
      q: "lilsuit",
      catalog: fakeCatalog([repo("jusfy/other", "2026-01-01T00:00:00Z")], {
        searchRepositories
      })
    });

    expect(searchRepositories).toHaveBeenCalledWith("lilsuit");
    expect(result.status).toBe("ok");
    if (result.status !== "ok") {
      return;
    }
    expect(result.repositories).toEqual([
      expect.objectContaining({ repository: "jusfy/lilsuit", monitorEnabled: false, careEnabled: false, reviewAuthors: null })
    ]);
  });
});

describe("setRepositoryMonitoringEnabled", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    ensureMonitoredRepositoriesReady.mockResolvedValue(undefined);
    getAiReviewConfig.mockResolvedValue({ cwd: null });
    listMonitoredRepositories.mockResolvedValue([]);
    getMonitoredRepositoryBySlug.mockResolvedValue(null);
  });

  it("PUT enable rejects inaccessible slug and resolves org repos missing from affiliation list", async () => {
    const resolveRepository = vi.fn(async (repository: string) =>
      repository.toLowerCase() === "jusfy/lilsuit"
        ? repo("jusfy/lilsuit", null)
        : null
    );
    const catalog = fakeCatalog([repo("acme/app", "2026-01-01T00:00:00Z")], {
      resolveRepository
    });

    for (const repository of ["nope/missing", "other/private"]) {
      const rejected = await setRepositoryMonitoringEnabled({
        repository,
        enabled: true,
        catalog
      });
      expect(rejected).toEqual({
        status: "not_found",
        message: "Repositório inacessível ou inexistente no GitHub."
      });
      expect(insertMonitoredRepository).not.toHaveBeenCalled();
      expect(resolveRepository).toHaveBeenCalledWith(repository);
    }

    insertMonitoredRepository.mockResolvedValue({
      id: "1",
      repository: "acme/app",
      defaultBranch: "main",
      sortOrder: 0,
       monitorEnabled: true,
      careEnabled: false,
      reviewAuthors: null,
      createdAt: new Date(),
      updatedAt: new Date()
    });

    const accepted = await setRepositoryMonitoringEnabled({
      repository: "acme/app",
      enabled: true,
      catalog
    });
    expect(accepted.status).toBe("ok");
    expect(insertMonitoredRepository).toHaveBeenCalledWith({
      repository: "acme/app",
      defaultBranch: "main",
      sortOrder: 0,
      monitorEnabled: true,
      careEnabled: false,
      reviewAuthors: null
    });

    insertMonitoredRepository.mockResolvedValue({
      id: "2",
      repository: "jusfy/lilsuit",
      defaultBranch: "main",
      sortOrder: 1,
       monitorEnabled: true,
      careEnabled: false,
      reviewAuthors: null,
      createdAt: new Date(),
      updatedAt: new Date()
    });
    listMonitoredRepositories.mockResolvedValue([
      monitoredRow("acme/app", { defaultBranch: "main" })
    ]);

    const viaResolve = await setRepositoryMonitoringEnabled({
      repository: "jusfy/lilsuit",
      enabled: true,
      catalog
    });
    expect(viaResolve.status).toBe("ok");
    expect(insertMonitoredRepository).toHaveBeenCalledWith({
      repository: "jusfy/lilsuit",
      defaultBranch: "main",
      sortOrder: 1,
      monitorEnabled: true,
      careEnabled: false,
      reviewAuthors: null
    });
  });

  it("monitor on persists and appears on catalog GET", async () => {
    insertMonitoredRepository.mockResolvedValue(
      monitoredRow("jusfy/jusfy-lawsuit", { defaultBranch: "master" })
    );
    const catalog = fakeCatalog([repo("jusfy/jusfy-lawsuit", "2026-01-01T00:00:00Z")]);
    const put = await setRepositoryMonitoringEnabled({
      repository: "jusfy/jusfy-lawsuit",
      enabled: true,
      catalog
    });
    expect(put.status).toBe("ok");
    if (put.status === "ok") {
      expect(put.repository?.monitorEnabled).toBe(true);
    }

    listMonitoredRepositories.mockResolvedValue([
      monitoredRow("jusfy/jusfy-lawsuit", { defaultBranch: "master" })
    ]);
    const get = await getRepositoryCatalog({ catalog });
    expect(get.status).toBe("ok");
    if (get.status === "ok") {
      expect(
        get.repositories.find((row) => row.repository === "jusfy/jusfy-lawsuit")?.monitorEnabled
      ).toBe(true);
    }
  });

  it("search includes accessible org repo for import", async () => {
    listMonitoredRepositories.mockResolvedValue([]);
    const result = await getRepositoryCatalog({
      q: "lawsuit",
      catalog: fakeCatalog([repo("jusfy/jusfy-lawsuit", "2026-01-01T00:00:00Z")])
    });
    expect(result.status).toBe("ok");
    if (result.status === "ok") {
      expect(result.repositories.some((row) => row.repository === "jusfy/jusfy-lawsuit")).toBe(
        true
      );
    }
  });
});

describe("setRepositoryActions lifecycle", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    ensureMonitoredRepositoriesReady.mockResolvedValue(undefined);
    getAiReviewConfig.mockResolvedValue({ cwd: null });
    listMonitoredRepositories.mockResolvedValue([]);
    getMonitoredRepositoryBySlug.mockResolvedValue(null);
  });

  it("PUT reviewAuthors null with no flags deletes row", async () => {
    const { setRepositoryActions } = await import(
      "@/modules/settings/lib/repository-discovery-service"
    );
    getMonitoredRepositoryBySlug.mockResolvedValue(
      monitoredRow("acme/app", {
        monitorEnabled: false,
        careEnabled: false,
        reviewAuthors: ["cavanus"]
      })
    );
    deleteMonitoredRepositoryBySlug.mockResolvedValue(true);

    const result = await setRepositoryActions({
      repository: "acme/app",
      reviewAuthors: null,
      catalog: fakeCatalog([repo("acme/app", null)])
    });

    expect(result.status).toBe("ok");
    expect(deleteMonitoredRepositoryBySlug).toHaveBeenCalledWith("acme/app");
  });

  it("PUT reviewAuthors empty array keeps review participation", async () => {
    const { setRepositoryActions } = await import(
      "@/modules/settings/lib/repository-discovery-service"
    );
    insertMonitoredRepository.mockResolvedValue(
      monitoredRow("acme/app", {
        monitorEnabled: false,
        careEnabled: false,
        reviewAuthors: []
      })
    );

    const result = await setRepositoryActions({
      repository: "acme/app",
      reviewAuthors: [],
      catalog: fakeCatalog([repo("acme/app", null)])
    });

    expect(result.status).toBe("ok");
    expect(insertMonitoredRepository).toHaveBeenCalledWith(
      expect.objectContaining({
        repository: "acme/app",
        reviewAuthors: [],
        monitorEnabled: false,
        careEnabled: false
      })
    );
    expect(deleteMonitoredRepositoryBySlug).not.toHaveBeenCalled();
  });
});

