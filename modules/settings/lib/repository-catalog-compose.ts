import {
  REPOSITORY_CATALOG_TOP_LIMIT,
  type GithubAccessibleRepository,
  type RepositoryCatalogItem
} from "@/modules/settings/lib/repository-discovery-types";

export type MonitoredSlugRow = {
  repository: string;
  defaultBranch: string;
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

function toItem(
  repo: GithubAccessibleRepository,
  enabled: boolean
): RepositoryCatalogItem {
  return {
    repository: repo.repository,
    defaultBranch: repo.defaultBranch,
    enabled,
    lastAuthoredCommitAt: repo.lastAuthoredCommitAt
  };
}

/** Top N by author's most recent commit, union every monitored slug. */
export function composeMainCatalog(
  accessible: GithubAccessibleRepository[],
  monitored: MonitoredSlugRow[],
  limit: number = REPOSITORY_CATALOG_TOP_LIMIT
): RepositoryCatalogItem[] {
  const monitoredBySlug = new Map(
    monitored.map((row) => [row.repository.toLowerCase(), row] as const)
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
    selected.set(key, toItem(row, monitoredBySlug.has(key)));
  }

  for (const row of monitored) {
    const key = row.repository.toLowerCase();
    if (selected.has(key)) {
      continue;
    }
    const accessibleRow = accessibleBySlug.get(key);
    selected.set(key, {
      repository: row.repository,
      defaultBranch: accessibleRow?.defaultBranch ?? row.defaultBranch,
      enabled: true,
      lastAuthoredCommitAt: accessibleRow?.lastAuthoredCommitAt ?? null
    });
  }

  return [...selected.values()].sort(compareByRecentCommit);
}

/** Case-insensitive substring match on owner/name across accessible repos. */
export function composeSearchCatalog(
  accessible: GithubAccessibleRepository[],
  monitored: MonitoredSlugRow[],
  query: string
): RepositoryCatalogItem[] {
  const needle = query.trim().toLowerCase();
  if (!needle) {
    return composeMainCatalog(accessible, monitored);
  }

  const monitoredKeys = new Set(monitored.map((row) => row.repository.toLowerCase()));

  return accessible
    .filter((row) => row.repository.toLowerCase().includes(needle))
    .map((row) => toItem(row, monitoredKeys.has(row.repository.toLowerCase())))
    .sort(compareByRecentCommit);
}
