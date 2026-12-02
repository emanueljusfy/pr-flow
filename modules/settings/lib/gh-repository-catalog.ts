import { z } from "zod";
import {
  defaultRunner,
  GhCommandError,
  GhUnauthenticatedError,
  type CommandRunner
} from "@/modules/prs/lib/gh-client";
import { createServerCache } from "@/modules/server-cache/lib/server-cache";
import type {
  GithubAccessibleRepository,
  RepositoryCatalogPort
} from "@/modules/settings/lib/repository-discovery-types";
import { getGhAuthenticatedLogin } from "@/modules/jira-branch/lib/gh-branch-client";

const accessiblePageSchema = z.object({
  data: z
    .object({
      viewer: z
        .object({
          repositories: z
            .object({
              pageInfo: z.object({
                hasNextPage: z.boolean(),
                endCursor: z.string().nullable().optional()
              }),
              nodes: z.array(
                z
                  .object({
                    nameWithOwner: z.string(),
                    isArchived: z.boolean().optional(),
                    defaultBranchRef: z
                      .object({
                        name: z.string()
                      })
                      .nullable()
                      .optional()
                  })
                  .passthrough()
              )
            })
            .passthrough()
        })
        .passthrough()
    })
    .passthrough()
});

const contributionsSchema = z.object({
  data: z
    .object({
      viewer: z
        .object({
          contributionsCollection: z
            .object({
              commitContributionsByRepository: z.array(
                z
                  .object({
                    repository: z
                      .object({
                        nameWithOwner: z.string()
                      })
                      .passthrough(),
                    contributions: z
                      .object({
                        nodes: z.array(
                          z
                            .object({
                              occurredAt: z.string()
                            })
                            .passthrough()
                        )
                      })
                      .passthrough()
                  })
                  .passthrough()
              )
            })
            .passthrough()
        })
        .passthrough()
    })
    .passthrough()
});

const accessibleReposQuery = `
query($cursor: String) {
  viewer {
    repositories(
      first: 100
      after: $cursor
      affiliations: [OWNER, COLLABORATOR, ORGANIZATION_MEMBER]
      orderBy: { field: NAME, direction: ASC }
    ) {
      pageInfo { hasNextPage endCursor }
      nodes {
        nameWithOwner
        isArchived
        defaultBranchRef { name }
      }
    }
  }
}
`;

const contributionsQuery = `
query {
  viewer {
    contributionsCollection {
      commitContributionsByRepository(maxRepositories: 100) {
        repository { nameWithOwner }
        contributions(first: 1, orderBy: { field: OCCURRED_AT, direction: DESC }) {
          nodes { occurredAt }
        }
      }
    }
  }
}
`;

const catalogCache = createServerCache<GithubAccessibleRepository[]>({
  name: "settings:github-repository-catalog",
  ttlMs: 2 * 60_000,
  staleTtlMs: 30 * 60_000
});

async function assertGhAuthenticated(run: CommandRunner): Promise<void> {
  const auth = await run(["auth", "status"]);
  if (auth.exitCode !== 0) {
    throw new GhUnauthenticatedError(
      "GitHub CLI sem autenticacao. Defina GH_TOKEN no .env ou execute `gh auth login`."
    );
  }
}

async function fetchCommitDatesByRepo(
  run: CommandRunner
): Promise<Map<string, string>> {
  const output = await run(["api", "graphql", "-f", `query=${contributionsQuery}`]);
  if (output.exitCode !== 0) {
    if (/gh auth login|not logged in|authentication/i.test(output.stderr)) {
      throw new GhUnauthenticatedError(
        "GitHub CLI sem autenticacao. Defina GH_TOKEN no .env ou execute `gh auth login`."
      );
    }
    throw new GhCommandError(output.stderr || "Falha ao listar contribuições de commits.");
  }

  let json: unknown;
  try {
    json = JSON.parse(output.stdout);
  } catch {
    throw new GhCommandError("Resposta inválida ao listar contribuições de commits.");
  }

  const parsed = contributionsSchema.safeParse(json);
  if (!parsed.success) {
    throw new GhCommandError("Resposta inesperada ao listar contribuições de commits.");
  }

  const dates = new Map<string, string>();
  for (const entry of parsed.data.data.viewer.contributionsCollection
    .commitContributionsByRepository) {
    const occurredAt = entry.contributions.nodes[0]?.occurredAt;
    if (!occurredAt) {
      continue;
    }
    dates.set(entry.repository.nameWithOwner.toLowerCase(), occurredAt);
  }
  return dates;
}

async function fetchAccessibleRepositoriesUncached(
  run: CommandRunner
): Promise<GithubAccessibleRepository[]> {
  await assertGhAuthenticated(run);
  await getGhAuthenticatedLogin(run);

  const commitDates = await fetchCommitDatesByRepo(run);
  const repos: GithubAccessibleRepository[] = [];
  let cursor: string | null = null;

  for (let page = 0; page < 10; page += 1) {
    const args = ["api", "graphql", "-f", `query=${accessibleReposQuery}`];
    if (cursor) {
      args.push("-F", `cursor=${cursor}`);
    }

    const output = await run(args);
    if (output.exitCode !== 0) {
      if (/gh auth login|not logged in|authentication/i.test(output.stderr)) {
        throw new GhUnauthenticatedError(
          "GitHub CLI sem autenticacao. Defina GH_TOKEN no .env ou execute `gh auth login`."
        );
      }
      throw new GhCommandError(output.stderr || "Falha ao listar repositórios acessíveis.");
    }

    let json: unknown;
    try {
      json = JSON.parse(output.stdout);
    } catch {
      throw new GhCommandError("Resposta inválida ao listar repositórios acessíveis.");
    }

    const parsed = accessiblePageSchema.safeParse(json);
    if (!parsed.success) {
      throw new GhCommandError("Resposta inesperada ao listar repositórios acessíveis.");
    }

    const connection = parsed.data.data.viewer.repositories;
    for (const node of connection.nodes) {
      if (node.isArchived) {
        continue;
      }
      const defaultBranch = node.defaultBranchRef?.name;
      if (!defaultBranch) {
        continue;
      }
      const key = node.nameWithOwner.toLowerCase();
      repos.push({
        repository: node.nameWithOwner,
        defaultBranch,
        lastAuthoredCommitAt: commitDates.get(key) ?? null
      });
    }

    if (!connection.pageInfo.hasNextPage || !connection.pageInfo.endCursor) {
      break;
    }
    cursor = connection.pageInfo.endCursor;
  }

  return repos;
}

export function clearGithubRepositoryCatalogCache(): void {
  catalogCache.clear();
}

export function createGithubRepositoryCatalog(
  run: CommandRunner = defaultRunner
): RepositoryCatalogPort {
  return {
    async listAccessibleRepositories() {
      return catalogCache.get("default", () => fetchAccessibleRepositoriesUncached(run));
    },

    async getRepositoryDefaultBranch(repository: string) {
      const [owner, name] = repository.split("/");
      if (!owner || !name) {
        return null;
      }

      const cached = catalogCache.peek("default");
      const fromCache = cached?.find(
        (row) => row.repository.toLowerCase() === repository.toLowerCase()
      );
      if (fromCache) {
        return fromCache.defaultBranch;
      }

      await assertGhAuthenticated(run);
      const output = await run([
        "api",
        `repos/${owner}/${name}`,
        "--jq",
        ".default_branch"
      ]);
      if (output.exitCode !== 0) {
        if (/gh auth login|not logged in|authentication/i.test(output.stderr)) {
          throw new GhUnauthenticatedError(
            "GitHub CLI sem autenticacao. Defina GH_TOKEN no .env ou execute `gh auth login`."
          );
        }
        return null;
      }
      const branch = output.stdout.trim();
      return branch || null;
    }
  };
}
