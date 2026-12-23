import * as z from "zod";
import { PR_DECISIONS_OWNER } from "@/modules/pr-decisions/lib/pr-decisions-validation";
import {
  defaultRunner,
  GhCommandError,
  GhUnauthenticatedError,
  listPullRequestComments,
  type CommandRunner
} from "@/modules/prs/lib/gh-client";
import type { DecisionChatPrContext } from "@/modules/pr-decisions/lib/pr-decisions-chat-prompt";

/** Char budget for the diff slice of the chat prompt. */
export const PR_DECISIONS_CHAT_DIFF_MAX = 12_000;
export const PR_DECISIONS_CHAT_COMMENTS_MAX = 8;
export const PR_DECISIONS_CHAT_COMMENT_BODY_MAX = 1_500;

const prTitleBodySchema = z.object({
  title: z.string().optional().default(""),
  body: z.string().nullable().optional().default("")
});

/** Truncates prompt slices; exported so tests can lock the AC 9 budget. */
export function truncateDecisionChatText(text: string, max: number): string {
  if (text.length <= max) {
    return text;
  }
  return `${text.slice(0, max)}\n…(truncado)`;
}

export type DecisionChatContextDeps = {
  run?: CommandRunner;
  listComments?: typeof listPullRequestComments;
};

/** Loads PR title/body, relevant comments, and a truncated diff for the chat prompt. */
export async function loadDecisionChatContext(
  input: { repo: string; pr: number; link: string | null },
  deps: DecisionChatContextDeps = {}
): Promise<DecisionChatPrContext> {
  const run = deps.run ?? defaultRunner;
  const repository = `${PR_DECISIONS_OWNER}/${input.repo}`;

  const view = await run(["pr", "view", String(input.pr), "--repo", repository, "--json", "title,body"]);
  if (view.exitCode !== 0) {
    if (/gh auth login|not logged in|authentication/i.test(view.stderr)) {
      throw new GhUnauthenticatedError(
        "GitHub CLI sem autenticacao. Defina GH_TOKEN no .env ou execute `gh auth login`."
      );
    }
    throw new GhCommandError(view.stderr || "Falha ao consultar a pull request");
  }

  let title = "";
  let body = "";
  try {
    const parsed = prTitleBodySchema.parse(JSON.parse(view.stdout));
    title = parsed.title;
    body = parsed.body ?? "";
  } catch {
    throw new GhCommandError("Resposta inválida do gh pr view.");
  }

  const listComments = deps.listComments ?? listPullRequestComments;
  let commentsText = "";
  try {
    const comments = await listComments({ repository, number: input.pr }, run);
    const picked = input.link
      ? comments.filter((comment) => comment.url === input.link || comment.url.startsWith(input.link!))
      : comments.slice(-PR_DECISIONS_CHAT_COMMENTS_MAX);
    const usable = picked.length > 0 ? picked : comments.slice(-PR_DECISIONS_CHAT_COMMENTS_MAX);
    commentsText = usable
      .map((comment) => {
        const who = comment.authorLogin ?? "?";
        return `@${who} (${comment.createdAt}):\n${truncateDecisionChatText(comment.body, PR_DECISIONS_CHAT_COMMENT_BODY_MAX)}`;
      })
      .join("\n\n");
  } catch {
    commentsText = "(não foi possível ler os comentários)";
  }

  const diffOut = await run(["pr", "diff", String(input.pr), "--repo", repository]);
  const diff =
    diffOut.exitCode === 0
      ? truncateDecisionChatText(diffOut.stdout, PR_DECISIONS_CHAT_DIFF_MAX)
      : `(falha ao ler diff: ${diffOut.stderr.slice(0, 200) || "erro"})`;

  return { title, body, comments: commentsText, diff };
}
