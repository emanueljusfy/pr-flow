import {
  GhCommandError,
  GhUnauthenticatedError
} from "@/modules/prs/lib/gh-client";
import {
  deleteMonitoredRepositoryBySlug,
  getMonitoredRepositoryBySlug,
  insertMonitoredRepository,
  listMonitoredRepositories
} from "@/modules/prs/lib/monitored-repository-repository";
import { ensureMonitoredRepositoriesReady } from "@/modules/prs/lib/monitored-repositories-service";
import {
  composeMainCatalog,
  composeSearchCatalog
} from "@/modules/settings/lib/repository-catalog-compose";
import { createGithubRepositoryCatalog } from "@/modules/settings/lib/gh-repository-catalog";
import type {
  RepositoryCatalogItem,
  RepositoryCatalogPort
} from "@/modules/settings/lib/repository-discovery-types";

export type RepositoryCatalogResult =
  | { status: "ok"; repositories: RepositoryCatalogItem[] }
  | { status: "unavailable"; message: string };

export type RepositoryMonitoringToggleResult =
  | { status: "ok"; repository: RepositoryCatalogItem }
  | { status: "invalid"; message: string }
  | { status: "not_found"; message: string }
  | { status: "unavailable"; message: string };

const DEFAULT_UNAVAILABLE =
  "Não foi possível falar com o GitHub. Confira o GH_TOKEN ou execute `gh auth login`.";

function unavailableMessage(error: unknown): string {
  if (error instanceof GhUnauthenticatedError || error instanceof GhCommandError) {
    return error.message || DEFAULT_UNAVAILABLE;
  }
  return DEFAULT_UNAVAILABLE;
}

export async function getRepositoryCatalog(options?: {
  q?: string;
  catalog?: RepositoryCatalogPort;
}): Promise<RepositoryCatalogResult> {
  const catalog = options?.catalog ?? createGithubRepositoryCatalog();

  try {
    await ensureMonitoredRepositoriesReady();
    const [accessible, monitored] = await Promise.all([
      catalog.listAccessibleRepositories(),
      listMonitoredRepositories()
    ]);

    const monitoredRows = monitored.map((row) => ({
      repository: row.repository,
      defaultBranch: row.defaultBranch
    }));

    const query = options?.q?.trim() ?? "";
    const repositories = query
      ? composeSearchCatalog(accessible, monitoredRows, query)
      : composeMainCatalog(accessible, monitoredRows);

    return { status: "ok", repositories };
  } catch (error) {
    return { status: "unavailable", message: unavailableMessage(error) };
  }
}

export async function setRepositoryMonitoringEnabled(options: {
  repository: string;
  enabled: boolean;
  catalog?: RepositoryCatalogPort;
}): Promise<RepositoryMonitoringToggleResult> {
  const catalog = options.catalog ?? createGithubRepositoryCatalog();
  const slug = options.repository.trim();

  try {
    await ensureMonitoredRepositoriesReady();

    if (!options.enabled) {
      const existing = await getMonitoredRepositoryBySlug(slug);
      if (existing) {
        await deleteMonitoredRepositoryBySlug(existing.repository);
      }

      let defaultBranch = existing?.defaultBranch ?? "master";
      let lastAuthoredCommitAt: string | null = null;
      try {
        const accessible = await catalog.listAccessibleRepositories();
        const match = accessible.find(
          (row) => row.repository.toLowerCase() === slug.toLowerCase()
        );
        if (match) {
          defaultBranch = match.defaultBranch;
          lastAuthoredCommitAt = match.lastAuthoredCommitAt;
        }
      } catch {
        // Keep last known branch when GitHub is down on disable.
      }

      return {
        status: "ok",
        repository: {
          repository: existing?.repository ?? slug,
          defaultBranch,
          enabled: false,
          lastAuthoredCommitAt
        }
      };
    }

    const existing = await getMonitoredRepositoryBySlug(slug);
    if (existing) {
      let lastAuthoredCommitAt: string | null = null;
      try {
        const accessible = await catalog.listAccessibleRepositories();
        lastAuthoredCommitAt =
          accessible.find((row) => row.repository.toLowerCase() === slug.toLowerCase())
            ?.lastAuthoredCommitAt ?? null;
      } catch {
        // ignore
      }

      return {
        status: "ok",
        repository: {
          repository: existing.repository,
          defaultBranch: existing.defaultBranch,
          enabled: true,
          lastAuthoredCommitAt
        }
      };
    }

    let accessibleMatch: { repository: string; defaultBranch: string; lastAuthoredCommitAt: string | null } | undefined;
    try {
      const accessible = await catalog.listAccessibleRepositories();
      accessibleMatch = accessible.find(
        (row) => row.repository.toLowerCase() === slug.toLowerCase()
      );
    } catch (error) {
      return { status: "unavailable", message: unavailableMessage(error) };
    }

    let defaultBranch = accessibleMatch?.defaultBranch ?? null;
    if (!defaultBranch) {
      try {
        defaultBranch = await catalog.getRepositoryDefaultBranch(slug);
      } catch (error) {
        return { status: "unavailable", message: unavailableMessage(error) };
      }
    }

    if (!defaultBranch) {
      return {
        status: "not_found",
        message: "Repositório inacessível ou inexistente no GitHub."
      };
    }

    const monitored = await listMonitoredRepositories();
    const inserted = await insertMonitoredRepository({
      repository: accessibleMatch?.repository ?? slug,
      defaultBranch,
      sortOrder: monitored.length
    });

    return {
      status: "ok",
      repository: {
        repository: inserted.repository,
        defaultBranch: inserted.defaultBranch,
        enabled: true,
        lastAuthoredCommitAt: accessibleMatch?.lastAuthoredCommitAt ?? null
      }
    };
  } catch (error) {
    return { status: "unavailable", message: unavailableMessage(error) };
  }
}
