import type { PrDecision } from "@/modules/pr-decisions/lib/pr-decisions-validation";

function decisionIdNumber(id: string): number {
  return Number(id.slice(1));
}

function byDecisionId(a: { id: string }, b: { id: string }): number {
  return decisionIdNumber(a.id) - decisionIdNumber(b.id);
}

/**
 * Comment the cuidar-prs routine reads, one command per line:
 * `aceito D1 D3`, `recuso D2`, `D4: <text>`. Built only from validated decisions.
 */
export function buildPrDecisionComment(decisions: readonly PrDecision[]): string {
  const sorted = [...decisions].sort(byDecisionId);
  const lines: string[] = [];

  const accepted = sorted.filter((decision) => decision.action === "accept").map((decision) => decision.id);
  if (accepted.length > 0) {
    lines.push(`aceito ${accepted.join(" ")}`);
  }

  const rejected = sorted.filter((decision) => decision.action === "reject").map((decision) => decision.id);
  if (rejected.length > 0) {
    lines.push(`recuso ${rejected.join(" ")}`);
  }

  for (const decision of sorted) {
    if (decision.action === "other") {
      lines.push(`${decision.id}: ${decision.text}`);
    }
  }

  return lines.join("\n");
}
