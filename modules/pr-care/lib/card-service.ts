import * as z from "zod";
import { isJiraConfigured } from "@/modules/jira/lib/jira-config";
import { ptBR } from "@/modules/messages/pt-BR";
import { CARE_ORG, type CareOpenedCard } from "@/modules/pr-care/lib/domain";
import { careJiraUrl, createCareJiraCard } from "@/modules/pr-care/lib/jira";
import { findCareCard, insertCareCard, loadCarePrState } from "@/modules/pr-care/lib/repository";
import { isSlackConfigured } from "@/modules/slack/lib/slack-config";
import { sendPrivateSlackMessage } from "@/modules/slack/lib/slack-private-message-service";

const copy = ptBR.prCare.cards;

const inputSchema = z
  .object({
    repo: z.string().regex(/^[A-Za-z0-9._-]{1,100}$/),
    pr: z.number().int().positive(),
    ft: z.string().regex(/^[A-Z][A-Z0-9]{1,9}-\d{1,7}$/),
    decisionId: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^D\d{1,4}$/),
    summary: z.string().trim().min(5).max(240),
    description: z.string().trim().min(1).max(8000)
  })
  .strict();

export type OpenCareCardDeps = {
  now?: () => Date;
  jiraConfigured?: () => boolean;
  createCard?: typeof createCareJiraCard;
  slackConfigured?: () => boolean;
  sendDm?: typeof sendPrivateSlackMessage;
};

export type OpenCareCardResult =
  | { ok: true; created: boolean; key: string; url: string }
  | { ok: false; code: "invalid" | "unknown_decision" | "jira_off" | "jira_failed"; error: string };

/**
 * Opens the Jira card a decision asked for and tells the owner on Slack.
 * Only for a decision the routine holds for that PR, and once per decision: a repeat returns the same card.
 */
export async function openCareCard(body: unknown, deps: OpenCareCardDeps = {}): Promise<OpenCareCardResult> {
  const parsed = inputSchema.safeParse(body);
  if (!parsed.success) {
    return { ok: false, code: "invalid", error: copy.invalidBody };
  }
  const input = parsed.data;
  const prKey = `${input.repo}#${input.pr}`;

  const existing = await findCareCard(prKey, input.decisionId);
  if (existing) {
    return { ok: true, created: false, key: existing.jiraKey, url: careJiraUrl(existing.jiraKey) };
  }
  const state = await loadCarePrState(prKey);
  if (!state || state.closed || !state.decisions?.items.some((item) => item.id === input.decisionId)) {
    return { ok: false, code: "unknown_decision", error: copy.unknownDecision(input.decisionId, prKey) };
  }
  if (!(deps.jiraConfigured ?? isJiraConfigured)()) {
    return { ok: false, code: "jira_off", error: copy.jiraOff };
  }

  const prUrl = `https://github.com/${CARE_ORG}/${input.repo}/pull/${input.pr}`;
  let key: string;
  try {
    key = await (deps.createCard ?? createCareJiraCard)({
      sourceFt: input.ft,
      summary: input.summary,
      description: input.description,
      origin: copy.origin(input.decisionId, prUrl)
    });
  } catch (error) {
    const detail = (error instanceof Error ? error.message : String(error)).slice(0, 200);
    return { ok: false, code: "jira_failed", error: copy.failed(detail) };
  }

  const card: CareOpenedCard = { prKey, decisionId: input.decisionId, jiraKey: key, summary: input.summary };
  await insertCareCard(card, (deps.now ?? (() => new Date()))());
  const url = careJiraUrl(key);
  if ((deps.slackConfigured ?? isSlackConfigured)()) {
    await (deps.sendDm ?? sendPrivateSlackMessage)({
      text: copy.dm(`[${key}](${url})`, input.summary, input.decisionId, `[${prKey}](${prUrl})`),
      markdown: true,
      dedupeKey: `pr-care-card:${key}`
    }).catch(() => undefined);
  }
  return { ok: true, created: true, key, url };
}
