import * as z from "zod";
import { isJiraConfigured } from "@/modules/jira/lib/jira-config";
import { ptBR } from "@/modules/messages/pt-BR";
import { CARE_ORG } from "@/modules/pr-care/lib/domain";
import { careJiraCommentUrl, commentCareJiraCard } from "@/modules/pr-care/lib/jira";
import { loadCarePrState } from "@/modules/pr-care/lib/repository";

const copy = ptBR.prCare.jiraComment;

const inputSchema = z
  .object({
    repo: z.string().regex(/^[A-Za-z0-9._-]{1,100}$/),
    pr: z.number().int().positive(),
    ft: z.string().regex(/^[A-Z]+-\d+$/),
    decisionId: z
      .string()
      .trim()
      .regex(/^D\d+$/i)
      .transform((value) => value.toUpperCase()),
    body: z.string().trim().min(1).max(8000)
  })
  .strict();

export type CommentCareCardDeps = {
  jiraConfigured?: () => boolean;
  postComment?: typeof commentCareJiraCard;
  loadState?: typeof loadCarePrState;
};

export type CommentCareCardResult =
  | { ok: true; key: string; commentId?: string; url: string }
  | { ok: false; code: "invalid" | "unknown_decision" | "wrong_card" | "jira_off" | "jira_failed"; error: string };

/**
 * Registers on the PR's own Jira card what a decision accepted by the owner asked for (decision, risk, acceptance).
 * Only for a decision the routine holds for that PR, and only on that PR's card.
 */
export async function commentCareCard(body: unknown, deps: CommentCareCardDeps = {}): Promise<CommentCareCardResult> {
  const parsed = inputSchema.safeParse(body);
  if (!parsed.success) {
    return { ok: false, code: "invalid", error: copy.invalidBody };
  }
  const input = parsed.data;
  const prKey = `${input.repo}#${input.pr}`;

  const state = await (deps.loadState ?? loadCarePrState)(prKey);
  if (!state || state.closed || !state.decisions?.items.some((item) => item.id === input.decisionId)) {
    return { ok: false, code: "unknown_decision", error: copy.unknownDecision(input.decisionId, prKey) };
  }
  if (state.ft && state.ft !== input.ft) {
    return { ok: false, code: "wrong_card", error: copy.wrongCard(input.ft, state.ft, prKey) };
  }
  if (!(deps.jiraConfigured ?? isJiraConfigured)()) {
    return { ok: false, code: "jira_off", error: copy.jiraOff };
  }

  const prUrl = `https://github.com/${CARE_ORG}/${input.repo}/pull/${input.pr}`;
  let commentId: string | undefined;
  try {
    commentId = await (deps.postComment ?? commentCareJiraCard)({
      ft: input.ft,
      body: input.body,
      origin: copy.origin(input.decisionId, prUrl)
    });
  } catch (error) {
    const detail = (error instanceof Error ? error.message : String(error)).slice(0, 200);
    return { ok: false, code: "jira_failed", error: copy.failed(detail) };
  }
  return { ok: true, key: input.ft, ...(commentId ? { commentId } : {}), url: careJiraCommentUrl(input.ft, commentId) };
}
