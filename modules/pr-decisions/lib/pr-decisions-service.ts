import { getGithubLogin } from "@/modules/app/lib/github-login-repository";
import { ptBR } from "@/modules/messages/pt-BR";
import {
  readPrDecisionLookup,
  type CuidarPrsDecisionLookup
} from "@/modules/pr-decisions/lib/cuidar-prs-state";
import { buildPrDecisionComment } from "@/modules/pr-decisions/lib/pr-decisions-comment";
import {
  resolvePrDecisionStatuses,
  type PrDecisionStatus
} from "@/modules/pr-decisions/lib/pr-decisions-status";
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
  listPullRequestComments,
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

export type PrDecisionStatusesResult = {
  lookup: CuidarPrsDecisionLookup;
  statuses: Record<string, PrDecisionStatus>;
  /** False when the PR comments could not be read: only what the routine closed is known. */
  commentsChecked: boolean;
};

/**
 * Status of each decision ID for the page. Never throws: without login or gh,
 * it falls back to the routine state alone.
 */
export async function loadPrDecisionStatuses(
  input: { repo: string; pr: number; ids: readonly string[] },
  deps: PostPrDecisionsDeps = {}
): Promise<PrDecisionStatusesResult> {
  const lookup = await (deps.readState ?? readPrDecisionLookup)(input.repo, input.pr);
  let login: string | null = null;
  let comments: Awaited<ReturnType<typeof listPullRequestComments>> = [];
  let commentsChecked = true;

  if (lookup.status === "ok" && lookup.items.length > 0) {
    commentsChecked = false;
    try {
      login = (await (deps.getLogin ?? getGithubLogin)())?.trim() || null;
      if (login) {
        comments = await listPullRequestComments(
          { repository: `${PR_DECISIONS_OWNER}/${input.repo}`, number: input.pr },
          deps.run ?? defaultRunner
        );
        commentsChecked = true;
      }
    } catch {
      commentsChecked = false;
    }
  }

  return {
    lookup,
    statuses: resolvePrDecisionStatuses({ ids: input.ids, lookup, comments, login }),
    commentsChecked
  };
}

/**
 * Posts the decisions comment on `jusfy/<repo>#<pr>`.
 * Only on an open PR authored by the GitHub login PR Flow is set up with,
 * and only for decisions still open (not closed by the routine nor already commented).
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

    const lookup = await (deps.readState ?? readPrDecisionLookup)(input.repo, input.pr);
    if (lookup.status === "ok") {
      const ids = input.decisions.map((decision) => decision.id);
      const comments =
        lookup.items.length > 0 ? await listPullRequestComments({ repository, number: input.pr }, run) : [];
      const statuses = resolvePrDecisionStatuses({ ids, lookup, comments, login });
      const notOpen = ids.filter((id) => statuses[id]?.state !== "open");
      if (notOpen.length > 0) {
        throw new PrDecisionsError(copy.alreadyDecided(notOpen.join(", ")), "already_decided");
      }
    }

    const body = buildPrDecisionComment(
      input.decisions,
      lookup.items.map((item) => ({
        id: item.id,
        task: item.fazer,
        proposal: item.proposta,
        what: item.o_que,
        link: item.link
      }))
    );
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
