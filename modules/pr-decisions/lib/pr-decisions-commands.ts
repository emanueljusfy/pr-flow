import type { PrDecisionAction } from "@/modules/pr-decisions/lib/pr-decisions-validation";

const MARKER_WORD = { accept: "aceito", reject: "recuso", other: "outra", done: "feito" } as const satisfies Record<
  PrDecisionAction,
  string
>;
const ACTION_BY_WORD = new Map(
  Object.entries(MARKER_WORD).map(([action, word]) => [word as string, action as PrDecisionAction])
);
const MARKER_PATTERN = /<!-- pr-flow:decisao D(\d+) (aceito|recuso|outra|feito) -->\s*$/;

/** Visible start of each decision line. */
export const PR_DECISION_PREFIX = {
  accept: "Vou fazer",
  reject: "Não vou fazer",
  other: "Decisão",
  done: "Já fiz"
} as const satisfies Record<PrDecisionAction, string>;
export const PR_DECISION_CONTEXT_LABEL = "contexto";

/** Hidden in the rendered comment: ties a described decision to its ID. */
export function prDecisionMarker(id: string, action: PrDecisionAction): string {
  return `<!-- pr-flow:decisao ${id} ${MARKER_WORD[action]} -->`;
}

export function hasPrDecisionMarker(text: string): boolean {
  return text.split(/\r?\n/).some((line) => MARKER_PATTERN.test(line));
}

/** The comment as GitHub renders it, without the markers. */
export function withoutPrDecisionMarkers(text: string): string {
  return text
    .split("\n")
    .map((line) => line.replace(MARKER_PATTERN, "").trimEnd())
    .join("\n");
}

function parseMarkedLine(line: string): PrDecisionCommand | null {
  const marker = MARKER_PATTERN.exec(line);
  const action = marker ? ACTION_BY_WORD.get(marker[2]) : undefined;
  if (!marker || !action) {
    return null;
  }
  const id = `D${Number(marker[1])}`;
  if (action !== "other") {
    return { id, action };
  }
  const text = line
    .slice(0, marker.index)
    .trim()
    .replace(/^\*\*[^*]+:\*\*\s*/, "")
    .replace(new RegExp(` · \\[${PR_DECISION_CONTEXT_LABEL}\\]\\(\\S+\\)$`), "");
  return { id, action, text };
}

const OTHER_PATTERN = /^\s*D(\d+)\s*:\s*(\S.*)$/i;
const ACCEPT_PATTERN = /^\s*aceit[oa]r?\b(.*)$/i;
const REJECT_PATTERN = /^\s*recus[oa]r?\b(.*)$/i;
const DONE_PATTERN = /^\s*feito\b(.*)$/i;
const ALL_PATTERN = /\b(tudo|todas|todos)\b/i;
const ID_PATTERN = /\bD(\d+)\b/gi;

export type PrDecisionCommand = { id: string; action: PrDecisionAction; text?: string };

/**
 * Decision commands in a PR comment. The decisions page posts described lines with a marker; by hand,
 * one per line: `aceito D1 D3`, `recuso tudo`, `feito D2`, `D4: <text>`. With a marker, only markers count,
 * so a described proposal is never read as a command.
 * The PR care routine and the decisions page both read comments through this.
 */
export function parsePrDecisionCommands(text: string, openIds: readonly string[]): PrDecisionCommand[] {
  if (hasPrDecisionMarker(text)) {
    return text.split(/\r?\n/).flatMap((line) => parseMarkedLine(line) ?? []);
  }
  const commands: PrDecisionCommand[] = [];
  for (const line of text.split(/\r?\n/)) {
    const other = OTHER_PATTERN.exec(line);
    if (other) {
      commands.push({ id: `D${Number(other[1])}`, action: "other", text: other[2].trim() });
      continue;
    }
    const rules: Array<[RegExp, PrDecisionAction]> = [
      [ACCEPT_PATTERN, "accept"],
      [REJECT_PATTERN, "reject"],
      [DONE_PATTERN, "done"]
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
