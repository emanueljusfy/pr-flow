export type GithubAccessibleRepository = {
  repository: string;
  defaultBranch: string;
  lastAuthoredCommitAt: string | null;
};

export type RepositoryCatalogItem = {
  repository: string;
  defaultBranch: string;
  enabled: boolean;
  lastAuthoredCommitAt: string | null;
};

export type RepositoryCatalogPort = {
  listAccessibleRepositories: () => Promise<GithubAccessibleRepository[]>;
  getRepositoryDefaultBranch: (repository: string) => Promise<string | null>;
};

export const REPOSITORY_CATALOG_TOP_LIMIT = 10;
