import * as z from "zod";
import {
  defaultRunner,
  GhCommandError,
  GhUnauthenticatedError,
  type CommandRunner
} from "@/modules/prs/lib/gh-client";
import type { RepositoryUser } from "@/modules/settings/lib/repository-users-validation";

const SEARCH_LIMIT = 12;

// mentionableUsers covers collaborators and org members, and `query` matches login and name.
const mentionableUsersQuery = `
query($owner: String!, $name: String!, $q: String!) {
  repository(owner: $owner, name: $name) {
    mentionableUsers(first: ${SEARCH_LIMIT}, query: $q) {
      nodes { login name }
    }
  }
}
`;

const mentionableUsersSchema = z.object({
  data: z.object({
    repository: z
      .object({
        mentionableUsers: z.object({
          nodes: z.array(
            z
              .object({
                login: z.string().min(1),
                name: z.string().nullable().optional()
              })
              .nullable()
          )
        })
      })
      .nullable()
  })
});

/** Searches GitHub users that can be mentioned in `owner/name`, by login or display name. */
export async function searchRepositoryUsers(
  repository: string,
  query: string,
  run: CommandRunner = defaultRunner
): Promise<RepositoryUser[]> {
  const [owner, name] = repository.split("/");
  const needle = query.trim().replace(/^@/, "");
  if (!owner || !name || !needle) {
    return [];
  }

  const output = await run([
    "api",
    "graphql",
    "-f",
    `query=${mentionableUsersQuery}`,
    "-f",
    `owner=${owner}`,
    "-f",
    `name=${name}`,
    "-f",
    `q=${needle}`
  ]);
  if (output.exitCode !== 0) {
    if (/gh auth login|not logged in|authentication/i.test(output.stderr)) {
      throw new GhUnauthenticatedError(
        "GitHub CLI sem autenticacao. Defina GH_TOKEN no .env ou execute `gh auth login`."
      );
    }
    throw new GhCommandError(output.stderr || "Falha ao buscar usuários no GitHub.");
  }

  let json: unknown;
  try {
    json = JSON.parse(output.stdout);
  } catch {
    throw new GhCommandError("Resposta inválida ao buscar usuários no GitHub.");
  }

  const parsed = mentionableUsersSchema.safeParse(json);
  if (!parsed.success) {
    throw new GhCommandError("Resposta inesperada ao buscar usuários no GitHub.");
  }

  const users: RepositoryUser[] = [];
  for (const node of parsed.data.data.repository?.mentionableUsers.nodes ?? []) {
    if (!node) {
      continue;
    }
    users.push({ login: node.login.toLowerCase(), name: node.name?.trim() || null });
  }
  return users;
}
