import { ptBR } from "@/modules/messages/pt-BR";
import { PR_DECISION_TEXT_MAX } from "@/modules/pr-decisions/lib/pr-decisions-validation";

const copy = ptBR.prDecisions.handoff.prompt;

export type PrDecisionHandoffInput = {
  prLabel: string;
  prUrl: string;
  item: {
    id: string;
    what: string | null;
    title?: string | null;
    task: string | null;
    commentSummary?: string | null;
    projectApplication?: string | null;
    proposal: string | null;
    steps?: string[] | null;
    reply?: string | null;
    requestedBy?: string | null;
    link: string | null;
    externalAccess?: string | null;
  };
};

/** Self-contained prompt for another agent, one with the access the routine lacks. The owner brings the result back. */
export function buildPrDecisionHandoffPrompt({ prLabel, prUrl, item }: PrDecisionHandoffInput): string {
  const text = (value: string | null | undefined) => value?.trim() || null;
  const steps = item.steps?.map((step) => step.trim()).filter(Boolean) ?? [];
  const headline = text(item.title) ?? text(item.task) ?? item.id;
  const section = (title: string, body: string | null) => (body ? `${title}:\n${body}` : null);

  return [
    copy.intro,
    [
      `${copy.pr}: ${prLabel} (${prUrl})`,
      `${copy.item}: ${item.id}, ${headline}`,
      text(item.requestedBy) ? `${copy.requestedBy}: ${text(item.requestedBy)}` : null,
      text(item.link) ? `${copy.comment}: ${text(item.link)}` : null
    ]
      .filter(Boolean)
      .join("\n"),
    section(copy.access, text(item.externalAccess)),
    section(copy.request, text(item.commentSummary)),
    section(copy.context, text(item.what)),
    section(copy.application, text(item.projectApplication)),
    section(copy.proposal, text(item.proposal)),
    section(copy.steps, steps.length > 0 ? steps.map((step, index) => `${index + 1}. ${step}`).join("\n") : null),
    section(copy.draft, text(item.reply)),
    section(copy.rules, copy.ruleLines.map((line) => `- ${line}`).join("\n")),
    section(copy.sendBack, copy.sendBackText(PR_DECISION_TEXT_MAX))
  ]
    .filter(Boolean)
    .join("\n\n");
}
