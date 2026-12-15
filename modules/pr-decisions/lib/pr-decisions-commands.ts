import type { PrDecisionAction } from "@/modules/pr-decisions/lib/pr-decisions-validation";

const OTHER_PATTERN = /^\s*D(\d+)\s*:\s*(\S.*)$/i;
const ACCEPT_PATTERN = /^\s*aceit[oa]r?\b(.*)$/i;
const REJECT_PATTERN = /^\s*recus[oa]r?\b(.*)$/i;
const ALL_PATTERN = /\b(tudo|todas|todos)\b/i;
const ID_PATTERN = /\bD(\d+)\b/gi;

export type PrDecisionCommand = { id: string; action: PrDecisionAction; text?: string };

/**
 * Decision commands in a PR comment, one per line: `aceito D1 D3`, `recuso tudo`, `D4: <text>`.
 * The PR care routine and the decisions page both read comments through this.
 */
export function parsePrDecisionCommands(text: string, openIds: readonly string[]): PrDecisionCommand[] {
  const commands: PrDecisionCommand[] = [];
  for (const line of text.split(/\r?\n/)) {
    const other = OTHER_PATTERN.exec(line);
    if (other) {
      commands.push({ id: `D${Number(other[1])}`, action: "other", text: other[2].trim() });
      continue;
    }
    const rules: Array<[RegExp, PrDecisionAction]> = [
      [ACCEPT_PATTERN, "accept"],
      [REJECT_PATTERN, "reject"]
    ];
    for (const [pattern, action] of rules) {
      const match = pattern.exec(line);
      if (!match) {
        continue;
      }
      const targets = ALL_PATTERN.test(match[1])
        ? openIds
        : [...match[1].matchAll(ID_PATTERN)].map((id) => `D${Number(id[1])}`);
      for (const id of targets) {
        commands.push({ id, action });
      }
    }
  }
  return commands;
}
