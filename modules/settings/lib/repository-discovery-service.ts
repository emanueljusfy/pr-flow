import { getAiReviewConfig, updateAiReviewConfig } from "@/modules/pr-ai-review/lib/repository";
import {
  GhCommandError,
  GhUnauthenticatedError
} from "@/modules/prs/lib/gh-client";
import {
  deleteMonitoredRepositoryBySlug,
  getMonitoredRepositoryBySlug,
  insertMonitoredRepository,
  listMonitoredRepositories,
  updateMonitoredRepository
} from "@/modules/prs/lib/monitored-repository-repository";
import { ensureMonitoredRepositoriesReady } from "@/modules/prs/lib/monitored-repositories-service";
import { hasAnyRepositoryAction } from "@/modules/prs/lib/repository-actions";
import {
  collectAuthorSuggestions,
  composeConfiguredCatalog,
  composeSearchCatalog
} from "@/modules/settings/lib/repository-catalog-compose";
import { createGithubRepositoryCatalog } from "@/modules/settings/lib/gh-repository-catalog";
import type {
  RepositoryCatalogItem,
  RepositoryCatalogPort
} from "@/modules/settings/lib/repository-discovery-types";

export type RepositoryCatalogResult =
  | {
      status: "ok";
      repositories: RepositoryCatalogItem[];
      cwd: string | null;
      authorSuggestions: string[];
    }
  | { status: "unavailable"; message: string };

export type RepositoryActionsUpdateResult =
  | { status: "ok"; repository?: RepositoryCatalogItem; cwd?: string | null }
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

function toConfiguredRows(
  rows: Awaited<ReturnType<typeof listMonitoredRepositories>>
) {
  return rows.map((row) => ({
    repository: row.repository,
    defaultBranch: row.defaultBranch,
    monitorEnabled: row.monitorEnabled,
    careEnabled: row.careEnabled,
    reviewAuthors: row.reviewAuthors
  }));
}

async function lastAuthoredFor(
  catalog: RepositoryCatalogPort,
  slug: string
): Promise<string | null> {
  try {
    const accessible = await catalog.listAccessibleRepositories();
    return (
      accessible.find((row) => row.repository.toLowerCase() === slug.toLowerCase())
        ?.lastAuthoredCommitAt ?? null
    );
  } catch {
    return null;
  }
}

function toCatalogItem(
  row: {
    repository: string;
    defaultBranch: string;
    monitorEnabled: boolean;
    careEnabled: boolean;
    reviewAuthors: string[] | null;
  },
  lastAuthoredCommitAt: string | null
): RepositoryCatalogItem {
  return {
    repository: row.repository,
    defaultBranch: row.defaultBranch,
    monitorEnabled: row.monitorEnabled,
    careEnabled: row.careEnabled,
    reviewAuthors: row.reviewAuthors,
    lastAuthoredCommitAt
  };
}

export async function getRepositoryCatalog(options?: {
  q?: string;
  catalog?: RepositoryCatalogPort;
}): Promise<RepositoryCatalogResult> {
  const catalog = options?.catalog ?? createGithubRepositoryCatalog();

  try {
    await ensureMonitoredRepositoriesReady();
    const query = options?.q?.trim() ?? "";

    // Opening the page: DB only — configured repos must show without waiting on GitHub.
    if (!query) {
      const [configured, aiConfig] = await Promise.all([
        listMonitoredRepositories(),
        getAiReviewConfig()
      ]);
      const configuredRows = toConfiguredRows(configured);
      return {
        status: "ok",
        repositories: composeConfiguredCatalog(configuredRows),
        cwd: aiConfig.cwd,
        authorSuggestions: collectAuthorSuggestions(configuredRows)
      };
    }

    const [accessible, configured, aiConfig, searched] = await Promise.all([
      catalog.listAccessibleRepositories(),
      listMonitoredRepositories(),
      getAiReviewConfig(),
      catalog.searchRepositories(query)
    ]);

    const configuredRows = toConfiguredRows(configured);
    const bySlug = new Map(
      accessible.map((row) => [row.repository.toLowerCase(), row] as const)
    );
    for (const row of searched) {
      const key = row.repository.toLowerCase();
      const existing = bySlug.get(key);
      if (!existing) {
        bySlug.set(key, row);
        continue;
      }
      if (!existing.lastAuthoredCommitAt && row.lastAuthoredCommitAt) {
        bySlug.set(key, { ...existing, lastAuthoredCommitAt: row.lastAuthoredCommitAt });
      }
    }

    return {
      status: "ok",
      repositories: composeSearchCatalog([...bySlug.values()], configuredRows, query),
      cwd: aiConfig.cwd,
      authorSuggestions: collectAuthorSuggestions(configuredRows)
    };
  } catch (error) {
    return { status: "unavailable", message: unavailableMessage(error) };
  }
}

export type RepositoryActionsPatch = {
  repository?: string;
  monitorEnabled?: boolean;
  careEnabled?: boolean;
  reviewAuthors?: string[] | null;
  cwd?: string | null;
  catalog?: RepositoryCatalogPort;
};

export async function setRepositoryActions(
  options: RepositoryActionsPatch
): Promise<RepositoryActionsUpdateResult> {
  const catalog = options.catalog ?? createGithubRepositoryCatalog();
  const hasCwd = options.cwd !== undefined;
  const hasRepoPatch =
    options.repository !== undefined &&
    (options.monitorEnabled !== undefined ||
      options.careEnabled !== undefined ||
      options.reviewAuthors !== undefined);

  if (!hasCwd && !hasRepoPatch) {
    return { status: "invalid", message: "Informe uma ação de repositório ou o diretório de trabalho." };
  }

  try {
    await ensureMonitoredRepositoriesReady();

    let cwdOut: string | null | undefined;
    if (hasCwd) {
      const updated = await updateAiReviewConfig({ cwd: options.cwd ?? null });
      cwdOut = updated.cwd;
    }

    if (!hasRepoPatch) {
      return { status: "ok", cwd: cwdOut };
    }

    const slug = options.repository!.trim();
    const existing = await getMonitoredRepositoryBySlug(slug);

    const nextMonitor = options.monitorEnabled ?? existing?.monitorEnabled ?? false;
    const nextCare = options.careEnabled ?? existing?.careEnabled ?? false;
    const nextAuthors =
      options.reviewAuthors !== undefined ? options.reviewAuthors : (existing?.reviewAuthors ?? null);

    const nextActions = {
      monitorEnabled: nextMonitor,
      careEnabled: nextCare,
      reviewAuthors: nextAuthors
    };

    if (!hasAnyRepositoryAction(nextActions)) {
      if (existing) {
        await deleteMonitoredRepositoryBySlug(existing.repository);
      }
      const lastAuthoredCommitAt = await lastAuthoredFor(catalog, slug);
      return {
        status: "ok",
        repository: toCatalogItem(
          {
            repository: existing?.repository ?? slug,
            defaultBranch: existing?.defaultBranch ?? "master",
            ...nextActions
          },
          lastAuthoredCommitAt
        ),
        cwd: cwdOut
      };
    }

    if (existing) {
      const updated = await updateMonitoredRepository(existing.id, nextActions);
      const lastAuthoredCommitAt = await lastAuthoredFor(catalog, slug);
      return {
        status: "ok",
        repository: toCatalogItem(updated!, lastAuthoredCommitAt),
        cwd: cwdOut
      };
    }

    let match: {
      repository: string;
      defaultBranch: string;
      lastAuthoredCommitAt: string | null;
    } | null = null;
    try {
      const accessible = await catalog.listAccessibleRepositories();
      match =
        accessible.find((row) => row.repository.toLowerCase() === slug.toLowerCase()) ?? null;
      if (!match) {
        match = await catalog.resolveRepository(slug);
      }
    } catch (error) {
      return { status: "unavailable", message: unavailableMessage(error) };
    }

    if (!match?.defaultBranch) {
      return {
        status: "not_found",
        message: "Repositório inacessível ou inexistente no GitHub."
      };
    }

    const configured = await listMonitoredRepositories();
    const inserted = await insertMonitoredRepository({
      repository: match.repository,
      defaultBranch: match.defaultBranch,
      sortOrder: configured.length,
      ...nextActions
    });

    return {
      status: "ok",
      repository: toCatalogItem(inserted, match.lastAuthoredCommitAt),
      cwd: cwdOut
    };
  } catch (error) {
    return { status: "unavailable", message: unavailableMessage(error) };
  }
}

/** @deprecated Prefer setRepositoryActions — kept for older tests during transition. */
export async function setRepositoryMonitoringEnabled(options: {
  repository: string;
  enabled: boolean;
  catalog?: RepositoryCatalogPort;
}): Promise<RepositoryActionsUpdateResult> {
  return setRepositoryActions({
    repository: options.repository,
    monitorEnabled: options.enabled,
    catalog: options.catalog
  });
}
