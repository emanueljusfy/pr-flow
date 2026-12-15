import type { CuidarPrsDecisionLookup } from "@/modules/pr-decisions/lib/cuidar-prs-state";
import { hasPrDecisionMarker, parsePrDecisionCommands } from "@/modules/pr-decisions/lib/pr-decisions-commands";
import type { PrDecisionAction } from "@/modules/pr-decisions/lib/pr-decisions-validation";

/** Comments the routine posts as the PR author carry this text and are never decisions. */
const ROUTINE_SIGNATURE = "Resposta da rotina de PRs do Emanuel";

export type PrDecisionStatus =
  | { state: "open" }
  | { state: "decided"; action: PrDecisionAction; commentUrl: string }
  | { state: "closed" };

export type PrDecisionComment = {
  authorLogin: string | null;
  body: string;
  createdAt: string;
  url: string;
};

function routineCommentKey(url: string): string | null {
  const match = /#issuecomment-(\d+)$/.exec(url);
  return match ? `conversa:${match[1]}` : null;
}

/**
 * Where each decision ID stands:
 * - `closed`: the routine state no longer lists it as open;
 * - `decided`: a comment of `login`, newer than the open decisions and not yet read by the routine, already commands it;
 * - `open`: still waiting (also when the routine read the command and kept the item open).
 * Without a readable state nothing can be told apart, so every ID stays `open`.
 */
export function resolvePrDecisionStatuses(input: {
  ids: readonly string[];
  lookup: CuidarPrsDecisionLookup;
  comments: readonly PrDecisionComment[];
  login: string | null;
}): Record<string, PrDecisionStatus> {
  const { ids, lookup, comments } = input;
  if (lookup.status !== "ok") {
    return Object.fromEntries(ids.map((id) => [id, { state: "open" } as PrDecisionStatus]));
  }

  const openIds = lookup.items.map((item) => item.id);
  const seen = new Set(lookup.seenCommentKeys);
  const login = input.login?.trim().toLowerCase();
  const decided = new Map<string, PrDecisionStatus>();

  for (const comment of login ? comments : []) {
    const fromRoutine = comment.body.includes(ROUTINE_SIGNATURE) && !hasPrDecisionMarker(comment.body);
    if (comment.authorLogin?.toLowerCase() !== login || fromRoutine) {
      continue;
    }
    if (lookup.since && comment.createdAt <= lookup.since) {
      continue;
    }
    const key = routineCommentKey(comment.url);
    if (key && seen.has(key)) {
      continue;
    }
    for (const command of parsePrDecisionCommands(comment.body, openIds)) {
      decided.set(command.id, { state: "decided", action: command.action, commentUrl: comment.url });
    }
  }

  return Object.fromEntries(
    ids.map((id): [string, PrDecisionStatus] => [
      id,
      openIds.includes(id) ? (decided.get(id) ?? { state: "open" }) : { state: "closed" }
    ])
  );
}
