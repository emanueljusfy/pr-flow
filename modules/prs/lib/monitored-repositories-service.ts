import { DEFAULT_MONITORED_REPOSITORY_BRANCH } from "@/modules/prs/lib/monitored-repository-defaults";
import {
  countMonitoredRepositories,
  insertMonitoredRepositoriesBatch,
  listMonitoredRepositories,
  type MonitoredRepositoryRecord
} from "@/modules/prs/lib/monitored-repository-repository";
import { hasAnyRepositoryAction } from "@/modules/prs/lib/repository-actions";
import { migrateLegacyAiReviewRepoFilter } from "@/modules/prs/lib/repository-actions-migration";
import { parseMonitoredRepositories } from "@/modules/prs/lib/repositories";

const NO_REPOSITORIES_MESSAGE =
  "Cadastre repositórios em Configurações → Repositórios (formato owner/repo).";

let seedPromise: Promise<void> | null = null;

export async function seedMonitoredRepositoriesFromEnvIfEmpty(): Promise<void> {
  const count = await countMonitoredRepositories();
  if (count > 0) {
    return;
  }

  const fromEnv = parseMonitoredRepositories(process.env.MONITORED_REPOSITORIES);
  if (fromEnv.length === 0) {
    return;
  }

  await insertMonitoredRepositoriesBatch(
    fromEnv.map((repository, index) => ({
      repository,
      defaultBranch: DEFAULT_MONITORED_REPOSITORY_BRANCH,
      sortOrder: index,
      monitorEnabled: true,
      careEnabled: false,
      reviewAuthors: null
    }))
  );
}

export async function ensureMonitoredRepositoriesReady(): Promise<void> {
  seedPromise ??= (async () => {
    await seedMonitoredRepositoriesFromEnvIfEmpty();
    await migrateLegacyAiReviewRepoFilter();
  })();
  await seedPromise;
}

export async function listMonitoredRepositoriesForApp(): Promise<MonitoredRepositoryRecord[]> {
  await ensureMonitoredRepositoriesReady();
  const rows = await listMonitoredRepositories();
  return rows.filter((row) => row.monitorEnabled);
}

/** Slugs that need PR sync: any action (monitor, care, or AI review). */
export async function getMonitoredRepositorySlugsForSync(): Promise<string[]> {
  await ensureMonitoredRepositoriesReady();
  const rows = await listMonitoredRepositories();
  return rows.filter((row) => hasAnyRepositoryAction(row)).map((row) => row.repository);
}

export async function listCareEnabledRepositorySlugs(): Promise<string[]> {
  await ensureMonitoredRepositoriesReady();
  const rows = await listMonitoredRepositories();
  return rows.filter((row) => row.careEnabled).map((row) => row.repository);
}

export async function listReviewRepositoryFilters(): Promise<
  Array<{ repository: string; authorLogins: string[] }>
> {
  await ensureMonitoredRepositoriesReady();
  const rows = await listMonitoredRepositories();
  return rows
    .filter((row) => row.reviewAuthors !== null)
    .map((row) => ({
      repository: row.repository,
      authorLogins: row.reviewAuthors ?? []
    }));
}

export function noMonitoredRepositoriesMessage(): string {
  return NO_REPOSITORIES_MESSAGE;
}

/** Reseta cache de seed (testes). */
export function resetMonitoredRepositoriesSeedCache(): void {
  seedPromise = null;
}
