import { getAiReviewConfig, updateAiReviewConfig } from "@/modules/pr-ai-review/lib/repository";
import { DEFAULT_MONITORED_REPOSITORY_BRANCH } from "@/modules/prs/lib/monitored-repository-defaults";
import {
  getMonitoredRepositoryBySlug,
  insertMonitoredRepository,
  listMonitoredRepositories,
  updateMonitoredRepository
} from "@/modules/prs/lib/monitored-repository-repository";
import { exactRepoPatternTokens } from "@/modules/prs/lib/repository-actions";

let migrated = false;
let migratePromise: Promise<void> | null = null;

/**
 * One-shot: exact tokens from legacy `repo_pattern` become review rows with the
 * former global `authorLogins`. Glob tokens are skipped (AD-046).
 */
export async function migrateLegacyAiReviewRepoFilter(): Promise<void> {
  if (migrated) {
    return;
  }
  migratePromise ??= (async () => {
    const config = await getAiReviewConfig();
    const pattern = config.repoPattern.trim();
    if (!pattern) {
      migrated = true;
      return;
    }

    const tokens = exactRepoPatternTokens(pattern);
    const authors = config.authorLogins;
    const existing = await listMonitoredRepositories();

    for (const token of tokens) {
      const slug = token.includes("/") ? token : guessSlug(token, existing);
      const row = await getMonitoredRepositoryBySlug(slug);
      if (row) {
        if (row.reviewAuthors === null) {
          await updateMonitoredRepository(row.id, { reviewAuthors: [...authors] });
        }
        continue;
      }
      await insertMonitoredRepository({
        repository: slug,
        defaultBranch: DEFAULT_MONITORED_REPOSITORY_BRANCH,
        sortOrder: existing.length,
        monitorEnabled: false,
        careEnabled: false,
        reviewAuthors: [...authors]
      });
    }

    await updateAiReviewConfig({ authorLogins: [], repoPattern: "" });
    migrated = true;
  })();

  try {
    await migratePromise;
  } catch (error) {
    migratePromise = null;
    throw error;
  }
}

function guessSlug(
  name: string,
  existing: Array<{ repository: string }>
): string {
  const lower = name.toLowerCase();
  const match = existing.find((row) => {
    const slash = row.repository.lastIndexOf("/");
    const short = slash === -1 ? row.repository : row.repository.slice(slash + 1);
    return short.toLowerCase() === lower;
  });
  return match?.repository ?? `jusfy/${name}`;
}

/** Test helper. */
export function resetRepositoryActionsMigrationCache(): void {
  migrated = false;
  migratePromise = null;
}
