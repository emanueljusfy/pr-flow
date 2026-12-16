/** Pure helpers for per-repo monitor / care / AI-review actions. */

export type RepositoryActions = {
  monitorEnabled: boolean;
  careEnabled: boolean;
  /** `null` = outside Revisor IA; `[]` = any author; otherwise allowlist. */
  reviewAuthors: string[] | null;
};

export function parseReviewAuthorsJson(raw: string | null | undefined): string[] | null {
  if (raw == null) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return null;
    }
    return [
      ...new Set(
        parsed
          .filter((item): item is string => typeof item === "string")
          .map((login) => login.trim().replace(/^@/, "").toLowerCase())
          .filter(Boolean)
      )
    ];
  } catch {
    return null;
  }
}

export function serializeReviewAuthors(authors: string[] | null): string | null {
  if (authors == null) {
    return null;
  }
  return JSON.stringify(
    [
      ...new Set(
        authors
          .map((login) => login.trim().replace(/^@/, "").toLowerCase())
          .filter(Boolean)
      )
    ]
  );
}

export function hasAnyRepositoryAction(actions: RepositoryActions): boolean {
  return actions.monitorEnabled || actions.careEnabled || actions.reviewAuthors !== null;
}

/** Short name or `owner/name` → comparable key (short name lowercased). */
export function repositoryShortName(repository: string): string {
  const trimmed = repository.trim().toLowerCase();
  const slash = trimmed.lastIndexOf("/");
  return slash === -1 ? trimmed : trimmed.slice(slash + 1);
}

export function repositoriesMatch(left: string, right: string): boolean {
  const a = left.trim().toLowerCase();
  const b = right.trim().toLowerCase();
  if (a === b) {
    return true;
  }
  return repositoryShortName(a) === repositoryShortName(b);
}

/** Exact comma-separated tokens only (no glob). */
export function exactRepoPatternTokens(repoPattern: string): string[] {
  return repoPattern
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && !part.includes("*"));
}
