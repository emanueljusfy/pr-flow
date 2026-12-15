import { getGithubLogin } from "@/modules/app/lib/github-login-repository";
import { ptBR } from "@/modules/messages/pt-BR";
import {
  readCuidarPrsDecisionItems,
  type CuidarPrsDecisionLookup
} from "@/modules/pr-decisions/lib/cuidar-prs-state";
import {
  resolvePrDecisionStatuses,
  type PrDecisionItemStatus
} from "@/modules/pr-decisions/lib/pr-decisions-answered";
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
  | "already_decided"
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
  readState?: (repo: string, pr: number) => Promise<CuidarPrsDecisionLookup>;
};

export type PrDecisionsView = {
  lookup: CuidarPrsDecisionLookup;
  statuses: Map<string, PrDecisionItemStatus>;
  checkError: string | null;
};

/**
 * Status of each requested decision for the page. Never throws: without gh or login,
 * only items the routine already removed from the state file are locked.
 */
export async function loadPrDecisionsView(
  input: { repo: string; pr: number; ids: readonly string[] },
  deps: PostPrDecisionsDeps = {}
): Promise<PrDecisionsView> {
  const run = deps.run ?? defaultRunner;
  const getLogin = deps.getLogin ?? getGithubLogin;
  const readState = deps.readState ?? readCuidarPrsDecisionItems;
  const lookup = await readState(input.repo, input.pr);

  let checkError: string | null = null;
  let comments: Awaited<ReturnType<typeof getPullRequestOverview>>["comments"] = [];
  const login = (await getLogin())?.trim() ?? "";
  if (!login) {
    checkError = copy.noLogin;
  } else {
    try {
      const overview = await getPullRequestOverview(
        { repository: `${PR_DECISIONS_OWNER}/${input.repo}`, number: input.pr },
        run
      );
      comments = overview.comments;
    } catch (error) {
      checkError = error instanceof Error ? error.message.trim() : String(error);
    }
  }

  return {
    lookup,
    statuses: resolvePrDecisionStatuses({ ids: input.ids, lookup, comments, ownerLogin: login }),
    checkError
  };
}

/**
 * Posts the decisions comment on `jusfy/<repo>#<pr>`.
 * Only on an open PR authored by the GitHub login PR Flow is set up with,
 * and only for decisions not yet answered on the PR nor already handled by the routine.
 */
export async function postPrDecisionsComment(
  input: PrDecisionsBody,
  deps: PostPrDecisionsDeps = {}
): Promise<PostPrDecisionsResult> {
  const run = deps.run ?? defaultRunner;
  const getLogin = deps.getLogin ?? getGithubLogin;
  const readState = deps.readState ?? readCuidarPrsDecisionItems;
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

    const ids = input.decisions.map((decision) => decision.id);
    const statuses = resolvePrDecisionStatuses({
      ids,
      lookup: await readState(input.repo, input.pr),
      comments: overview.comments,
      ownerLogin: login
    });
    const locked = ids
      .filter((id) => statuses.get(id)?.state !== "open")
      .sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
    if (locked.length > 0) {
      throw new PrDecisionsError(copy.alreadyDecided(label, locked.join(", ")), "already_decided");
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
