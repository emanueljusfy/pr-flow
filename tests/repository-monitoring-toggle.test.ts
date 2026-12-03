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
});
