import { describe, expect, it } from "vitest";
import {
  composeMainCatalog,
  composeSearchCatalog
} from "@/modules/settings/lib/repository-catalog-compose";
import type { GithubAccessibleRepository } from "@/modules/settings/lib/repository-discovery-types";

function repo(
  repository: string,
  lastAuthoredCommitAt: string | null,
  defaultBranch = "main"
): GithubAccessibleRepository {
  return { repository, defaultBranch, lastAuthoredCommitAt };
}

describe("composeMainCatalog", () => {
  it("catalog without q is top 10 union monitored", () => {
    const accessible = Array.from({ length: 12 }, (_, index) =>
      repo(`acme/app-${index}`, `2026-01-${String(index + 1).padStart(2, "0")}T00:00:00Z`)
    );
    const monitored = [{ repository: "acme/legacy", defaultBranch: "master" }];

    const catalog = composeMainCatalog(accessible, monitored);

    expect(catalog).toHaveLength(11);
    expect(catalog.map((row) => row.repository).slice(0, 10)).toEqual([
      "acme/app-11",
      "acme/app-10",
      "acme/app-9",
      "acme/app-8",
      "acme/app-7",
      "acme/app-6",
      "acme/app-5",
      "acme/app-4",
      "acme/app-3",
      "acme/app-2"
    ]);
    expect(catalog.some((row) => row.repository === "acme/legacy" && row.enabled)).toBe(true);
    expect(catalog.some((row) => row.repository === "acme/app-0")).toBe(false);
    expect(catalog.some((row) => row.repository === "acme/app-1")).toBe(false);
  });

  it("enabled flag matches monitored rows", () => {
    const accessible = [
      repo("acme/a", "2026-02-01T00:00:00Z"),
      repo("acme/b", "2026-01-01T00:00:00Z")
    ];
    const catalog = composeMainCatalog(accessible, [
      { repository: "acme/a", defaultBranch: "main" }
    ]);

    expect(catalog.find((row) => row.repository === "acme/a")?.enabled).toBe(true);
    expect(catalog.find((row) => row.repository === "acme/b")?.enabled).toBe(false);
  });

  it("empty catalog when no accessible and no monitored", () => {
    expect(composeMainCatalog([], [])).toEqual([]);
  });

  it("disabled monitored outside top 10 leaves catalog", () => {
    const accessible = Array.from({ length: 12 }, (_, index) =>
      repo(`acme/app-${index}`, `2026-01-${String(index + 1).padStart(2, "0")}T00:00:00Z`)
    );

    const withMonitored = composeMainCatalog(accessible, [
      { repository: "acme/app-0", defaultBranch: "main" }
    ]);
    expect(withMonitored.some((row) => row.repository === "acme/app-0")).toBe(true);

    const withoutMonitored = composeMainCatalog(accessible, []);
    expect(withoutMonitored.some((row) => row.repository === "acme/app-0")).toBe(false);
  });
});

describe("composeSearchCatalog", () => {
  it("search matches accessible slugs outside top 10", () => {
    const accessible = Array.from({ length: 12 }, (_, index) =>
      repo(`acme/app-${index}`, `2026-01-${String(index + 1).padStart(2, "0")}T00:00:00Z`)
    );
    const results = composeSearchCatalog(
      accessible,
      [{ repository: "acme/app-0", defaultBranch: "main" }],
      "APP-0"
    );

    expect(results).toEqual([
      expect.objectContaining({
        repository: "acme/app-0",
        enabled: true
      })
    ]);
  });
});
