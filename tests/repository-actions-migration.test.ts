import { describe, expect, it, vi } from "vitest";
import { withArtifactTestDb } from "./artifact-test-db";

vi.mock("@/modules/settings/lib/gh-repository-catalog", () => ({
  createGithubRepositoryCatalog: () => ({
    listAccessibleRepositories: async () => [],
    searchRepositories: async () => [],
    resolveRepository: async () => null,
    getRepositoryDefaultBranch: async () => null
  }),
  clearGithubRepositoryCatalogCache: vi.fn()
}));

describe("repository actions migration", () => {
  it("migrates exact tokens and skips globs", async () => {
    await withArtifactTestDb(async () => {
      const { resetMonitoredRepositoriesSeedCache } = await import(
        "@/modules/prs/lib/monitored-repositories-service"
      );
      const { resetRepositoryActionsMigrationCache } = await import(
        "@/modules/prs/lib/repository-actions-migration"
      );
      resetMonitoredRepositoriesSeedCache();
      resetRepositoryActionsMigrationCache();
      delete process.env.MONITORED_REPOSITORIES;

      const { updateAiReviewConfig, getAiReviewConfig } = await import(
        "@/modules/pr-ai-review/lib/repository"
      );
      await updateAiReviewConfig({
        authorLogins: ["cavanus", "leocaldeirajusfy"],
        repoPattern: "jusfy-lawsuit, justracker-*, jusfy-front"
      });

      const { ensureMonitoredRepositoriesReady, listReviewRepositoryFilters } = await import(
        "@/modules/prs/lib/monitored-repositories-service"
      );
      await ensureMonitoredRepositoriesReady();

      const filters = await listReviewRepositoryFilters();
      const repos = filters.map((row) => row.repository).sort();
      expect(repos).toEqual(["jusfy/jusfy-front", "jusfy/jusfy-lawsuit"]);
      expect(filters.every((row) => row.authorLogins.includes("cavanus"))).toBe(true);
      expect(filters.some((row) => row.repository.includes("justracker"))).toBe(false);

      const config = await getAiReviewConfig();
      expect(config.repoPattern).toBe("");
      expect(config.authorLogins).toEqual([]);
    });
  });
});
