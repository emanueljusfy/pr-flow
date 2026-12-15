import {
  PR_DECISION_CONTEXT_LABEL,
  PR_DECISION_PREFIX,
  prDecisionMarker
} from "@/modules/pr-decisions/lib/pr-decisions-commands";
import type { PrDecision } from "@/modules/pr-decisions/lib/pr-decisions-validation";

/** What the owner is deciding on, as the routine stored it. */
export type PrDecisionSubject = {
  id: string;
  /** One sentence on what gets done; older items only have the full proposal. */
  task?: string | null;
  proposal?: string | null;
  what?: string | null;
  link?: string | null;
};

const ROUTINE_SIGNATURE_SENTENCE = /\s*Resposta da rotina de PRs do Emanuel\.?/g;

function decisionIdNumber(id: string): number {
  return Number(id.slice(1));
}

/** One line, unable to forge a marker or to pass for a comment of the routine. */
function publicLine(text: string): string {
  return text
    .replace(ROUTINE_SIGNATURE_SENTENCE, "")
    .replace(/<!--/g, "&lt;!--")
    .replace(/-->/g, "--&gt;")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Comment posted on the PR, one line per decision: people read what will be done,
 * the routine reads the hidden marker with the decision ID.
 */
export function buildPrDecisionComment(
  decisions: readonly PrDecision[],
  subjects: readonly PrDecisionSubject[]
): string {
  const byId = new Map(subjects.map((subject) => [subject.id, subject]));
  return [...decisions]
    .sort((a, b) => decisionIdNumber(a.id) - decisionIdNumber(b.id))
    .map((decision) => {
      const subject = byId.get(decision.id);
      const source =
        decision.action === "other" ? decision.text : subject?.task || subject?.proposal || subject?.what;
      const text = publicLine(source ?? "") || decision.id;
      const context = subject?.link ? ` · [${PR_DECISION_CONTEXT_LABEL}](${subject.link})` : "";
      return `**${PR_DECISION_PREFIX[decision.action]}:** ${text}${context} ${prDecisionMarker(decision.id, decision.action)}`;
    })
    .join("\n\n");
}
