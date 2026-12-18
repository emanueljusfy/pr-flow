import { CARE_FEEDBACK_MAX, careBaseUrl, type CareDecisionItem } from "@/modules/pr-care/lib/domain";
import { ptBR } from "@/modules/messages/pt-BR";

const copy = ptBR.prCare.manual.handoff;

export type ManualHandoffInput = {
  repo: string;
  pr: number;
  prUrl: string;
  item: Pick<CareDecisionItem, "id" | "what" | "task" | "link" | "requestedBy" | "runbook">;
  /** Base URL of PR Flow the agent calls back; defaults to the configured app URL. */
  baseUrl?: string;
};

/**
 * Self-contained prompt for another agent to run a manual item and send the result back to PR Flow.
 * It names the endpoint and the MCP tool with the item's own repo, PR and id filled in.
 */
export function buildManualHandoffPrompt(input: ManualHandoffInput): string {
  const { repo, pr, prUrl, item } = input;
  const baseUrl = input.baseUrl ?? careBaseUrl();
  const headline = item.task?.trim() || item.what.trim();
  const runbook = item.runbook;
  const env = runbook ? copy.envLabel[runbook.env] : null;
  const lines: string[] = [
    copy.intro,
    "",
    `${copy.pr}: jusfy/${repo}#${pr} ${prUrl}`,
    `${copy.item}: ${item.id} — ${headline}`
  ];
  if (item.requestedBy) {
    lines.push(`${copy.requestedBy}: ${item.requestedBy}`);
  }
  if (item.link) {
    lines.push(`${copy.comment}: ${item.link}`);
  }
  lines.push("", `${copy.context}: ${item.what.trim()}`);
  if (runbook) {
    lines.push("", `${copy.goal}: ${runbook.goal}`);
    if (env) {
      lines.push(`${copy.env}: ${env}`);
    }
    if (runbook.steps.length > 0) {
      lines.push("", `${copy.steps}:`, ...runbook.steps.map((step, index) => `${index + 1}. ${step}`));
    }
    if (runbook.expected) {
      lines.push("", `${copy.expected}: ${runbook.expected}`);
    }
    if (runbook.feedbackAsk) {
      lines.push(`${copy.sendBack}: ${runbook.feedbackAsk}`);
    }
  } else {
    lines.push("", copy.noRunbook);
  }
  lines.push("", `${copy.rules}:`, ...copy.ruleLines);
  if (runbook?.env === "prd") {
    lines.push(copy.prdRule);
  }
  lines.push(
    "",
    copy.callbackTitle,
    `- HTTP: curl -s -X POST ${baseUrl}/api/prs/care/actions/feedback -H 'content-type: application/json' -d '{"repo":"${repo}","pr":${pr},"id":"${item.id}","text":"<resultado em texto, uma linha JSON válida: escape aspas e quebras de linha>"}'`,
    `- MCP: ${copy.mcpTool} com repo "${repo}", pr ${pr}, id "${item.id}" e text.`,
    copy.callbackLimit(CARE_FEEDBACK_MAX)
  );
  return lines.join("\n");
}
