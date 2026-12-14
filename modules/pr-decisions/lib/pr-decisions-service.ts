import { getGithubLogin } from "@/modules/app/lib/github-login-repository";
import { ptBR } from "@/modules/messages/pt-BR";
import { buildPrDecisionComment } from "@/modules/pr-decisions/lib/pr-decisions-comment";
import {
  PR_DECISIONS_OWNER,
  type PrDecisionsBody
} from "@/modules/pr-decisions/lib/pr-decisions-validation";
import {
  GhCommandError,
  GhUnauthenticatedError,
  commentOnPullRequest,
  defaultRunner,
  getPullRequestOverview,
  type CommandRunner
} from "@/modules/prs/lib/gh-client";

const copy = ptBR.prDecisions.errors;

export type PrDecisionsErrorCode =
  | "no_login"
  | "not_open"
  | "not_author"
  | "unauthenticated"
  | "gh_failed";

export class PrDecisionsError extends Error {
  constructor(
    message: string,
    readonly code: PrDecisionsErrorCode
  ) {
    super(message);
    this.name = "PrDecisionsError";
  }
}

export type PostPrDecisionsResult = {
  commentUrl: string | null;
  prUrl: string;
  body: string;
};

export type PostPrDecisionsDeps = {
  run?: CommandRunner;
  getLogin?: () => Promise<string | null>;
};

/**
 * Posts the decisions comment on `jusfy/<repo>#<pr>`.
 * Only on an open PR authored by the GitHub login PR Flow is set up with.
 */
export async function postPrDecisionsComment(
  input: PrDecisionsBody,
  deps: PostPrDecisionsDeps = {}
): Promise<PostPrDecisionsResult> {
  const run = deps.run ?? defaultRunner;
  const getLogin = deps.getLogin ?? getGithubLogin;
  const repository = `${PR_DECISIONS_OWNER}/${input.repo}`;
  const label = `${repository}#${input.pr}`;

  const login = (await getLogin())?.trim();
  if (!login) {
    throw new PrDecisionsError(copy.noLogin, "no_login");
  }

  try {
    const overview = await getPullRequestOverview({ repository, number: input.pr }, run);
    if (overview.state !== "OPEN") {
      throw new PrDecisionsError(copy.notOpen(label, overview.state), "not_open");
    }
    if (overview.authorLogin?.toLowerCase() !== login.toLowerCase()) {
      throw new PrDecisionsError(copy.notAuthor(label, overview.authorLogin ?? "?", login), "not_author");
    }

    const body = buildPrDecisionComment(input.decisions);
    const commentUrl = await commentOnPullRequest({ repository, number: input.pr, body }, run);
    return { commentUrl, prUrl: overview.url, body };
  } catch (error) {
    if (error instanceof PrDecisionsError) {
      throw error;
    }
    if (error instanceof GhUnauthenticatedError) {
      throw new PrDecisionsError(error.message, "unauthenticated");
    }
    if (error instanceof GhCommandError) {
      throw new PrDecisionsError(copy.ghFailed(label, error.message.trim()), "gh_failed");
    }
    throw error;
  }
}
