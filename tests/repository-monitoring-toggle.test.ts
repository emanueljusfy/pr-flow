import { describe, expect, it, vi } from "vitest";
import { withArtifactTestDb } from "./artifact-test-db";

vi.mock("@/modules/settings/lib/gh-repository-catalog", () => ({
  createGithubRepositoryCatalog: () => ({
    listAccessibleRepositories: async () => [
      {
        repository: "acme/watched",
        defaultBranch: "main",
        lastAuthoredCommitAt: "2026-01-15T00:00:00Z"
      }
    ],
    searchRepositories: async () => [],
    resolveRepository: async (repository: string) =>
      repository === "acme/watched"
        ? {
            repository: "acme/watched",
            defaultBranch: "main",
            lastAuthoredCommitAt: "2026-01-15T00:00:00Z"
          }
        : null,
    getRepositoryDefaultBranch: async (repository: string) =>
      repository === "acme/watched" ? "main" : null
  }),
  clearGithubRepositoryCatalogCache: vi.fn()
}));

describe("repository monitoring toggle consumers", () => {
  it("enabled repo appears in sync slugs", async () => {
    await withArtifactTestDb(async () => {
      const { resetMonitoredRepositoriesSeedCache } = await import(
        "@/modules/prs/lib/monitored-repositories-service"
      );
      resetMonitoredRepositoriesSeedCache();
      delete process.env.MONITORED_REPOSITORIES;

      const { setRepositoryMonitoringEnabled } = await import(
        "@/modules/settings/lib/repository-discovery-service"
      );
      const enabled = await setRepositoryMonitoringEnabled({
        repository: "acme/watched",
        enabled: true
      });
      expect(enabled.status).toBe("ok");

      const { getMonitoredRepositorySlugsForSync, listMonitoredRepositoriesForApp } = await import(
        "@/modules/prs/lib/monitored-repositories-service"
      );

      await expect(getMonitoredRepositorySlugsForSync()).resolves.toContain("acme/watched");
      const rows = await listMonitoredRepositoriesForApp();
      expect(rows.some((row) => row.repository === "acme/watched")).toBe(true);
    });
  });

  it("disabled repo absent from sync slugs", async () => {
    await withArtifactTestDb(async () => {
      const { resetMonitoredRepositoriesSeedCache } = await import(
        "@/modules/prs/lib/monitored-repositories-service"
      );
      resetMonitoredRepositoriesSeedCache();
      delete process.env.MONITORED_REPOSITORIES;

      const { setRepositoryMonitoringEnabled } = await import(
        "@/modules/settings/lib/repository-discovery-service"
      );
      await setRepositoryMonitoringEnabled({ repository: "acme/watched", enabled: true });
      const disabled = await setRepositoryMonitoringEnabled({
        repository: "acme/watched",
        enabled: false
      });
      expect(disabled.status).toBe("ok");

      const { getMonitoredRepositorySlugsForSync } = await import(
        "@/modules/prs/lib/monitored-repositories-service"
      );
      await expect(getMonitoredRepositorySlugsForSync()).resolves.not.toContain("acme/watched");
    });
  });

  it("empty reviewAuthors keeps repo in sync union", async () => {
    await withArtifactTestDb(async () => {
      const { resetMonitoredRepositoriesSeedCache } = await import(
        "@/modules/prs/lib/monitored-repositories-service"
      );
      resetMonitoredRepositoriesSeedCache();
      delete process.env.MONITORED_REPOSITORIES;

      const { insertMonitoredRepository } = await import(
        "@/modules/prs/lib/monitored-repository-repository"
      );
      await insertMonitoredRepository({
        repository: "acme/review-any",
        defaultBranch: "main",
        sortOrder: 0,
        monitorEnabled: false,
        careEnabled: false,
        reviewAuthors: []
      });

      const { getMonitoredRepositorySlugsForSync } = await import(
        "@/modules/prs/lib/monitored-repositories-service"
      );
      await expect(getMonitoredRepositorySlugsForSync()).resolves.toContain("acme/review-any");
    });
  });

  it("sync slugs union monitor care and review", async () => {
    await withArtifactTestDb(async () => {
      const { resetMonitoredRepositoriesSeedCache } = await import(
        "@/modules/prs/lib/monitored-repositories-service"
      );
      resetMonitoredRepositoriesSeedCache();
      delete process.env.MONITORED_REPOSITORIES;

      const { setRepositoryActions } = await import(
        "@/modules/settings/lib/repository-discovery-service"
      );

      await setRepositoryActions({ repository: "acme/watched", monitorEnabled: true });
      await setRepositoryActions({ repository: "acme/care-only", careEnabled: true });
      await setRepositoryActions({
        repository: "acme/review-only",
        reviewAuthors: ["cavanus"]
      });

      // Force catalog resolve for care/review-only by mocking — resolve may 404 without gh.
      // Insert via repository layer when resolve fails for fake slugs.
      const { insertMonitoredRepository, listMonitoredRepositories } = await import(
        "@/modules/prs/lib/monitored-repository-repository"
      );
      const existing = await listMonitoredRepositories();
      if (!existing.some((row) => row.repository === "acme/care-only")) {
        await insertMonitoredRepository({
          repository: "acme/care-only",
          defaultBranch: "main",
          sortOrder: 1,
          monitorEnabled: false,
          careEnabled: true,
          reviewAuthors: null
        });
      }
      if (!existing.some((row) => row.repository === "acme/review-only")) {
        await insertMonitoredRepository({
          repository: "acme/review-only",
          defaultBranch: "main",
          sortOrder: 2,
          monitorEnabled: false,
          careEnabled: false,
          reviewAuthors: ["cavanus"]
        });
      }

      const { getMonitoredRepositorySlugsForSync } = await import(
        "@/modules/prs/lib/monitored-repositories-service"
      );
      const slugs = await getMonitoredRepositorySlugsForSync();
      expect(slugs).toEqual(
        expect.arrayContaining(["acme/watched", "acme/care-only", "acme/review-only"])
      );

      await setRepositoryActions({
        repository: "acme/watched",
        monitorEnabled: false,
        careEnabled: false,
        reviewAuthors: null
      });
      const after = await getMonitoredRepositorySlugsForSync();
      expect(after).not.toContain("acme/watched");
    });
  });
});
