import {
  REPOSITORY_CATALOG_TOP_LIMIT,
  type GithubAccessibleRepository,
  type RepositoryCatalogItem
} from "@/modules/settings/lib/repository-discovery-types";

export type ConfiguredRepositoryRow = {
  repository: string;
  defaultBranch: string;
  monitorEnabled: boolean;
  careEnabled: boolean;
  reviewAuthors: string[] | null;
};

function compareByRecentCommit(a: RepositoryCatalogItem, b: RepositoryCatalogItem): number {
  if (a.lastAuthoredCommitAt && b.lastAuthoredCommitAt) {
    return b.lastAuthoredCommitAt.localeCompare(a.lastAuthoredCommitAt);
  }
  if (a.lastAuthoredCommitAt) {
    return -1;
  }
  if (b.lastAuthoredCommitAt) {
    return 1;
  }
  return a.repository.localeCompare(b.repository);
}

function emptyActions(): Pick<
  RepositoryCatalogItem,
  "monitorEnabled" | "careEnabled" | "reviewAuthors"
> {
  return { monitorEnabled: false, careEnabled: false, reviewAuthors: null };
}

function toItem(
  repo: GithubAccessibleRepository,
  configured: ConfiguredRepositoryRow | undefined
): RepositoryCatalogItem {
  return {
    repository: repo.repository,
    defaultBranch: repo.defaultBranch,
    monitorEnabled: configured?.monitorEnabled ?? false,
    careEnabled: configured?.careEnabled ?? false,
    reviewAuthors: configured?.reviewAuthors ?? null,
    lastAuthoredCommitAt: repo.lastAuthoredCommitAt
  };
}

/** Configured rows only — used when the settings page opens (no GitHub). */
export function composeConfiguredCatalog(
  configured: ConfiguredRepositoryRow[]
): RepositoryCatalogItem[] {
  return configured
    .map((row) => ({
      repository: row.repository,
      defaultBranch: row.defaultBranch,
      monitorEnabled: row.monitorEnabled,
      careEnabled: row.careEnabled,
      reviewAuthors: row.reviewAuthors,
      lastAuthoredCommitAt: null as string | null
    }))
    .sort((a, b) => a.repository.localeCompare(b.repository));
}

/** Unique GitHub logins already saved on any configured repo (for author combobox). */
export function collectAuthorSuggestions(configured: ConfiguredRepositoryRow[]): string[] {
  const logins = new Set<string>();
  for (const row of configured) {
    if (!row.reviewAuthors) {
      continue;
    }
    for (const login of row.reviewAuthors) {
      const normalized = login.trim().replace(/^@/, "").toLowerCase();
      if (normalized) {
        logins.add(normalized);
      }
    }
  }
  return [...logins].sort((a, b) => a.localeCompare(b));
}

/** Top N by author's most recent commit, union every configured slug. */
export function composeMainCatalog(
  accessible: GithubAccessibleRepository[],
  configured: ConfiguredRepositoryRow[],
  limit: number = REPOSITORY_CATALOG_TOP_LIMIT
): RepositoryCatalogItem[] {
  const configuredBySlug = new Map(
    configured.map((row) => [row.repository.toLowerCase(), row] as const)
  );
  const accessibleBySlug = new Map(
    accessible.map((row) => [row.repository.toLowerCase(), row] as const)
  );

  const ranked = [...accessible]
    .filter((row) => row.lastAuthoredCommitAt)
    .sort((a, b) => {
      const left = a.lastAuthoredCommitAt ?? "";
      const right = b.lastAuthoredCommitAt ?? "";
      return right.localeCompare(left);
    })
    .slice(0, limit);

  const selected = new Map<string, RepositoryCatalogItem>();

  for (const row of ranked) {
    const key = row.repository.toLowerCase();
    selected.set(key, toItem(row, configuredBySlug.get(key)));
  }

  for (const row of configured) {
    const key = row.repository.toLowerCase();
    if (selected.has(key)) {
      continue;
    }
    const accessibleRow = accessibleBySlug.get(key);
    selected.set(key, {
      repository: row.repository,
      defaultBranch: accessibleRow?.defaultBranch ?? row.defaultBranch,
      monitorEnabled: row.monitorEnabled,
      careEnabled: row.careEnabled,
      reviewAuthors: row.reviewAuthors,
      lastAuthoredCommitAt: accessibleRow?.lastAuthoredCommitAt ?? null
    });
  }

  return [...selected.values()].sort(compareByRecentCommit);
}

/** Case-insensitive substring match on owner/name across accessible repos. */
export function composeSearchCatalog(
  accessible: GithubAccessibleRepository[],
  configured: ConfiguredRepositoryRow[],
  query: string
): RepositoryCatalogItem[] {
  const needle = query.trim().toLowerCase();
  if (!needle) {
    return composeMainCatalog(accessible, configured);
  }

  const configuredBySlug = new Map(
    configured.map((row) => [row.repository.toLowerCase(), row] as const)
  );

  return accessible
    .filter((row) => row.repository.toLowerCase().includes(needle))
    .map((row) => toItem(row, configuredBySlug.get(row.repository.toLowerCase())))
    .sort(compareByRecentCommit);
}

export { emptyActions };
