import { z } from "zod";
import { ptBR } from "@/modules/messages/pt-BR";
import { getGithubLogin } from "@/modules/app/lib/github-login-repository";
import { careApplyingIdSet } from "@/modules/pr-care/lib/applying";
import { tryAcquireCareAgentLock } from "@/modules/pr-care/lib/agent-lock";
import { collectCarePr } from "@/modules/pr-care/lib/collect";
import { CARE_FEEDBACK_MAX, careFeedbackPending, type CareState } from "@/modules/pr-care/lib/domain";
import { settleCareManualItem } from "@/modules/pr-care/lib/record";
import { loadCareState, saveCareState } from "@/modules/pr-care/lib/repository";
import {
  GhCommandError,
  GhUnauthenticatedError,
  commentOnPullRequest,
  defaultRunner,
  getPullRequestOverview,
  type CommandRunner
} from "@/modules/prs/lib/gh-client";
import { PR_DECISIONS_OWNER } from "@/modules/pr-decisions/lib/pr-decisions-validation";

export const careManualReplyBodySchema = z
  .object({
    repo: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .regex(/^[A-Za-z0-9._-]+$/),
    pr: z.coerce.number().int().positive().max(10_000_000),
    id: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^D\d+$/),
    text: z.string().trim().min(1).max(CARE_FEEDBACK_MAX)
  })
  .strict();

export type CareManualReplyCode =
  | "invalid"
  | "unknown_item"
  | "no_draft"
  | "closed"
  | "busy"
  | "not_open"
  | "not_author"
  | "no_login"
  | "unauthenticated"
  | "gh_failed";

export type CareManualReplyResult =
  | { ok: true; replyUrl: string | null; rereview: string[]; rereviewError?: string }
  | { ok: false; code: CareManualReplyCode; error: string };

export type CareManualReplyDeps = {
  now?: () => Date;
  run?: CommandRunner;
  getLogin?: () => Promise<string | null>;
  loadState?: () => Promise<CareState>;
  saveState?: (state: CareState, scope: { keys: string[]; global: boolean }) => Promise<void>;
  collectOne?: typeof collectCarePr;
};

const THREAD_ANCHOR = /#discussion_r(\d+)\b/;

const copy = ptBR.prCare.manual.reply;

function ghFailure(error: unknown): CareManualReplyResult {
  if (error instanceof GhUnauthenticatedError) {
    return { ok: false, code: "unauthenticated", error: copy.unauthenticated };
  }
  if (error instanceof GhCommandError) {
    return { ok: false, code: "gh_failed", error: `${copy.gh_failed} ${error.message.trim().slice(0, 200)}`.trim() };
  }
  throw error;
}

/**
 * Posts the owner's approved reply for a manual item: in the reviewer's thread when the item came from
 * a code comment, else as a PR comment that links the comment. Asks the requester for a new review when
 * they already reviewed and are not asked now. Settles the item only after the post went out.
 */
export async function postCareManualReply(body: unknown, deps: CareManualReplyDeps = {}): Promise<CareManualReplyResult> {
  const parsed = careManualReplyBodySchema.safeParse(body);
  if (!parsed.success) {
    return { ok: false, code: "invalid", error: copy.invalid };
  }
  const { repo, pr, id, text } = parsed.data;
  const key = `${repo}#${pr}`;
  const now = (deps.now ?? (() => new Date()))();
  const run = deps.run ?? defaultRunner;

  const state = await (deps.loadState ?? loadCareState)();
  const seen = state.prs[key];
  const item = seen?.decisions?.items.find((entry) => entry.id === id);
  if (!item) {
    const settled = (seen?.settled ?? []).some((entry) => entry.id === id);
    return settled
      ? { ok: false, code: "closed", error: copy.closed }
      : { ok: false, code: "unknown_item", error: copy.unknown_item };
  }
  if (!item.manual || item.wait) {
    return { ok: false, code: "unknown_item", error: copy.unknown_item };
  }
  if (!item.draft || item.draft.status !== "ready" || careFeedbackPending(item) || !item.feedback) {
    return { ok: false, code: "no_draft", error: copy.no_draft };
  }
  if (careApplyingIdSet(seen, now).has(id)) {
    return { ok: false, code: "busy", error: copy.busy };
  }

  const release = tryAcquireCareAgentLock(key);
  if (!release) {
    return { ok: false, code: "busy", error: copy.busy };
  }
  try {
    const login = (await (deps.getLogin ?? getGithubLogin)())?.trim();
    if (!login) {
      return { ok: false, code: "no_login", error: copy.no_login };
    }
    const repository = `${PR_DECISIONS_OWNER}/${repo}`;
    const overview = await getPullRequestOverview({ repository, number: pr }, run).catch(ghFailure);
    if ("ok" in overview) {
      return overview;
    }
    if (overview.state !== "OPEN") {
      return { ok: false, code: "not_open", error: copy.not_open };
    }
    if (overview.authorLogin?.toLowerCase() !== login.toLowerCase()) {
      return { ok: false, code: "not_author", error: copy.not_author };
    }

    const threadId = item.link?.match(THREAD_ANCHOR)?.[1];
    let replyUrl: string | null;
    try {
      if (threadId) {
        const output = await run([
          "api",
          "-X",
          "POST",
          `repos/${repository}/pulls/${pr}/comments/${threadId}/replies`,
          "-f",
          `body=${text}`
        ]);
        if (output.exitCode !== 0) {
          throw new GhCommandError(output.stderr || "falha ao responder a thread");
        }
        replyUrl = (JSON.parse(output.stdout) as { html_url?: string }).html_url ?? null;
      } else {
        const link = item.link ? `\n\n[comentário](${item.link})` : "";
        replyUrl = await commentOnPullRequest({ repository, number: pr, body: `${text}${link}` }, run);
      }
    } catch (error) {
      return ghFailure(error);
    }

    const rereview = await requestReviewAgain({
      repo,
      pr,
      login,
      requestedBy: item.requestedBy,
      run,
      collectOne: deps.collectOne ?? collectCarePr
    });

    const fresh = await (deps.loadState ?? loadCareState)();
    const settled = settleCareManualItem(fresh, key, {
      id,
      action: "done",
      what: item.task ?? item.what,
      text,
      link: item.link,
      commentUrl: replyUrl ?? item.link ?? "",
      at: now.toISOString()
    });
    await (deps.saveState ?? ((value, scope) => saveCareState(value, scope)))(settled, { keys: [key], global: false });
    return { ok: true, replyUrl, rereview: rereview.requested, ...(rereview.error ? { rereviewError: rereview.error } : {}) };
  } finally {
    release();
  }
}

/** Asks again only a human who already reviewed and is not asked now. Never throws. */
async function requestReviewAgain(input: {
  repo: string;
  pr: number;
  login: string;
  requestedBy: string | undefined;
  run: CommandRunner;
  collectOne: typeof collectCarePr;
}): Promise<{ requested: string[]; error?: string }> {
  const requester = input.requestedBy?.trim();
  if (!requester || requester.endsWith("[bot]") || requester.toLowerCase() === input.login.toLowerCase()) {
    return { requested: [] };
  }
  try {
    const raw = await input.collectOne(input.repo, input.pr, input.login, input.run);
    const reviewed = Object.keys(raw.reviewSubmittedAt ?? {}).some((name) => name.toLowerCase() === requester.toLowerCase());
    const asked = raw.requestedReviewers.some((name) => name.toLowerCase() === requester.toLowerCase());
    if (!reviewed || asked) {
      return { requested: [] };
    }
    const output = await input.run([
      "api",
      "-X",
      "POST",
      `repos/${PR_DECISIONS_OWNER}/${input.repo}/pulls/${input.pr}/requested_reviewers`,
      "-f",
      `reviewers[]=${requester}`
    ]);
    if (output.exitCode !== 0) {
      return { requested: [], error: output.stderr.trim().slice(0, 200) };
    }
    return { requested: [requester] };
  } catch (error) {
    return { requested: [], error: error instanceof Error ? error.message.slice(0, 200) : String(error) };
  }
}
