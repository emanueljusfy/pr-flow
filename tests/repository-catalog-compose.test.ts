import { describe, expect, it } from "vitest";
import {
  collectAuthorSuggestions,
  composeConfiguredCatalog,
  composeMainCatalog,
  composeSearchCatalog,
  type ConfiguredRepositoryRow
} from "@/modules/settings/lib/repository-catalog-compose";
import type { GithubAccessibleRepository } from "@/modules/settings/lib/repository-discovery-types";

function repo(
  repository: string,
  lastAuthoredCommitAt: string | null,
  defaultBranch = "main"
): GithubAccessibleRepository {
  return { repository, defaultBranch, lastAuthoredCommitAt };
}

function configured(
  repository: string,
  overrides: Partial<ConfiguredRepositoryRow> = {}
): ConfiguredRepositoryRow {
  return {
    repository,
    defaultBranch: "main",
    monitorEnabled: true,
    careEnabled: false,
    reviewAuthors: null,
    ...overrides
  };
}

describe("composeConfiguredCatalog", () => {
  it("returns only configured rows sorted by slug", () => {
    const catalog = composeConfiguredCatalog([
      configured("acme/z", { careEnabled: true }),
      configured("acme/a", { reviewAuthors: ["alice"] })
    ]);
    expect(catalog.map((row) => row.repository)).toEqual(["acme/a", "acme/z"]);
    expect(catalog[0]).toEqual(
      expect.objectContaining({
        repository: "acme/a",
        reviewAuthors: ["alice"],
        lastAuthoredCommitAt: null
      })
    );
  });
});

describe("collectAuthorSuggestions", () => {
  it("unions unique logins from configured reviewAuthors", () => {
    expect(
      collectAuthorSuggestions([
        configured("acme/a", { reviewAuthors: ["Bob", "@alice"] }),
        configured("acme/b", { reviewAuthors: [] }),
        configured("acme/c", { reviewAuthors: null }),
        configured("acme/d", { reviewAuthors: ["alice", "carol"] })
      ])
    ).toEqual(["alice", "bob", "carol"]);
  });
});

describe("composeMainCatalog", () => {
  it("catalog without q is top 10 union monitored", () => {
    const accessible = Array.from({ length: 12 }, (_, index) =>
      repo(`acme/app-${index}`, `2026-01-${String(index + 1).padStart(2, "0")}T00:00:00Z`)
    );
    const rows = [configured("acme/legacy", { defaultBranch: "master" })];

    const catalog = composeMainCatalog(accessible, rows);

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
    expect(
      catalog.some((row) => row.repository === "acme/legacy" && row.monitorEnabled)
    ).toBe(true);
    expect(catalog.some((row) => row.repository === "acme/app-0")).toBe(false);
    expect(catalog.some((row) => row.repository === "acme/app-1")).toBe(false);
  });

  it("enabled flag matches monitored rows", () => {
    const accessible = [
      repo("acme/a", "2026-02-01T00:00:00Z"),
      repo("acme/b", "2026-01-01T00:00:00Z")
    ];
    const catalog = composeMainCatalog(accessible, [configured("acme/a")]);

    expect(catalog.find((row) => row.repository === "acme/a")?.monitorEnabled).toBe(true);
    expect(catalog.find((row) => row.repository === "acme/b")?.monitorEnabled).toBe(false);
  });

  it("empty catalog when no accessible and no monitored", () => {
    expect(composeMainCatalog([], [])).toEqual([]);
  });

  it("disabled monitored outside top 10 leaves catalog", () => {
    const accessible = Array.from({ length: 12 }, (_, index) =>
      repo(`acme/app-${index}`, `2026-01-${String(index + 1).padStart(2, "0")}T00:00:00Z`)
    );

    const withMonitored = composeMainCatalog(accessible, [configured("acme/app-0")]);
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
    const results = composeSearchCatalog(accessible, [configured("acme/app-0")], "APP-0");

    expect(results).toEqual([
      expect.objectContaining({
        repository: "acme/app-0",
        monitorEnabled: true
      })
    ]);
  });

  it("search includes accessible org repo for import", () => {
    const accessible = [repo("jusfy/jusfy-lawsuit", "2026-01-01T00:00:00Z")];
    const results = composeSearchCatalog(accessible, [], "lawsuit");
    expect(results).toEqual([
      expect.objectContaining({
        repository: "jusfy/jusfy-lawsuit",
        monitorEnabled: false,
        careEnabled: false,
        reviewAuthors: null
      })
    ]);
  });
});
