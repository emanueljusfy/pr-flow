import type { CuidarPrsDecisionLookup } from "@/modules/pr-decisions/lib/cuidar-prs-state";
import type { PullRequestComment } from "@/modules/prs/lib/gh-client";

/** Signature on the cuidar-prs routine's own comments; they never carry a decision. */
export const CUIDAR_PRS_SIGNATURE = "Resposta da rotina de PRs do Emanuel.";

const ID_RE = /\bD(\d+)\b/gi;
const ACCEPT_RE = /^\s*aceit[oa]r?\b(.*)$/i;
const REJECT_RE = /^\s*recus[oa]r?\b(.*)$/i;
const OTHER_RE = /^\s*D(\d+)\s*:\s*\S/i;
const ALL_RE = /\b(tudo|todas|todos)\b/i;

export type PrDecisionItemStatus =
  | { state: "open" }
  | { state: "answered"; commentUrl: string | null }
  | { state: "closed" };

/**
 * IDs a comment decides, read line by line like the routine's `coletar.py`:
 * `aceito D1 D3`, `recuso D2`, `D4: texto`; `aceito tudo` covers every ID in `allIds`.
 */
export function decidedIdsInComment(text: string, allIds: readonly string[]): string[] {
  const ids: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const other = OTHER_RE.exec(line);
    if (other) {
      ids.push(`D${Number(other[1])}`);
      continue;
    }
    const command = ACCEPT_RE.exec(line) ?? REJECT_RE.exec(line);
    if (!command) {
      continue;
    }
    const rest = command[1] ?? "";
    if (ALL_RE.test(rest)) {
      ids.push(...allIds);
    } else {
      ids.push(...[...rest.matchAll(ID_RE)].map((match) => `D${Number(match[1])}`));
    }
  }
  return [...new Set(ids)];
}

/**
 * Where each requested decision stands. Answered: the owner already commented a command for it on the PR
 * (IDs are never reused in a PR; `tudo` only counts from comments after the batch opened).
 * Closed: the routine already took it out of a readable state file.
 */
export function resolvePrDecisionStatuses(input: {
  ids: readonly string[];
  lookup: CuidarPrsDecisionLookup;
  comments: readonly PullRequestComment[];
  ownerLogin: string;
}): Map<string, PrDecisionItemStatus> {
  const owner = input.ownerLogin.trim().toLowerCase();
  const answered = new Map<string, string | null>();
  for (const comment of input.comments) {
    if (comment.authorLogin?.toLowerCase() !== owner || comment.body.includes(CUIDAR_PRS_SIGNATURE)) {
      continue;
    }
    const coversAll = !input.lookup.since || comment.createdAt > input.lookup.since;
    for (const id of decidedIdsInComment(comment.body, coversAll ? input.ids : [])) {
      if (!answered.has(id)) {
        answered.set(id, comment.url || null);
      }
    }
  }

  const inState = new Set(input.lookup.items.map((item) => item.id));
  const statuses = new Map<string, PrDecisionItemStatus>();
  for (const id of input.ids) {
    if (answered.has(id)) {
      statuses.set(id, { state: "answered", commentUrl: answered.get(id) ?? null });
    } else if (input.lookup.status === "ok" && !inState.has(id)) {
      statuses.set(id, { state: "closed" });
    } else {
      statuses.set(id, { state: "open" });
    }
  }
  return statuses;
}
