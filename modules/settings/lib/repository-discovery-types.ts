export type GithubAccessibleRepository = {
  repository: string;
  defaultBranch: string;
  lastAuthoredCommitAt: string | null;
};

export type RepositoryCatalogItem = {
  repository: string;
  defaultBranch: string;
  monitorEnabled: boolean;
  careEnabled: boolean;
  /** `null` = outside Revisor IA; `[]` = any author; otherwise allowlist. */
  reviewAuthors: string[] | null;
  lastAuthoredCommitAt: string | null;
};

export type RepositoryCatalogPort = {
  listAccessibleRepositories: () => Promise<GithubAccessibleRepository[]>;
  /**
   * Finds repos the token can see that may be missing from `viewer.repositories`
   * (common for private org repos). Used by the settings search box.
   */
  searchRepositories: (query: string) => Promise<GithubAccessibleRepository[]>;
  getRepositoryDefaultBranch: (repository: string) => Promise<string | null>;
  /** Direct `repos/owner/name` lookup when the slug is not in the affiliation list. */
  resolveRepository: (repository: string) => Promise<GithubAccessibleRepository | null>;
};

export const REPOSITORY_CATALOG_TOP_LIMIT = 10;
