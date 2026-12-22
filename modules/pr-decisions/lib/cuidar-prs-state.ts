import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { getCareConfig, loadCarePrState } from "@/modules/pr-care/lib/repository";
import {
  cuidarPrsDecisionItemSchema,
  cuidarPrsStateSchema,
  isHttpUrl,
  type CuidarPrsDecisionItem
} from "@/modules/pr-decisions/lib/pr-decisions-validation";

export type CuidarPrsStateStatus = "ok" | "missing" | "invalid";

export type CuidarPrsDecisionLookup = {
  status: CuidarPrsStateStatus;
  items: CuidarPrsDecisionItem[];
  /** When the open decisions started (`decisoes.desde`); older comments are not commands. */
  since: string | null;
  /** Conversation comments the routine already read (`conversa:<comment id>`). */
  seenCommentKeys: string[];
};

const EMPTY = { items: [], since: null, seenCommentKeys: [] };

/** `CUIDAR_PRS_STATE_PATH` or `~/.local/state/cuidar-prs/estado.json`. */
export function getCuidarPrsStatePath(): string {
  const fromEnv = process.env.CUIDAR_PRS_STATE_PATH?.trim();
  return fromEnv || path.join(homedir(), ".local", "state", "cuidar-prs", "estado.json");
}

/**
 * Open decisions of `<repo>#<pr>`: from the PR care module once it took over the routine,
 * from the old skill's state file until then.
 */
export async function readPrDecisionLookup(repo: string, pr: number): Promise<CuidarPrsDecisionLookup> {
  if (!(await getCareConfig()).legacyImported) {
    return readCuidarPrsDecisionItems(repo, pr);
  }
  const state = await loadCarePrState(`${repo}#${pr}`);
  return {
    status: "ok",
    items: (state?.decisions?.items ?? []).map((item) => ({
      id: item.id,
      o_que: item.what,
      proposta: item.proposal,
      fazer: item.task,
      wait: item.wait,
      link: isHttpUrl(item.link) ? item.link : undefined,
      title: item.title,
      commentSummary: item.commentSummary,
      concept: item.concept,
      projectApplication: item.projectApplication,
      blocking: item.blocking,
      requestedBy: item.requestedBy,
      history: item.history?.filter((entry) => isHttpUrl(entry.url)),
      steps: item.steps,
      reply: item.reply,
      externalAccess: item.externalAccess
    })),
    since: state?.decisions?.since ?? null,
    seenCommentKeys: Object.keys(state?.conversation ?? {})
  };
}

/** Decision items the old skill stored for `<repo>#<pr>`. Missing or malformed state never throws. */
export async function readCuidarPrsDecisionItems(
  repo: string,
  pr: number,
  statePath: string = getCuidarPrsStatePath()
): Promise<CuidarPrsDecisionLookup> {
  let raw: string;
  try {
    raw = await readFile(statePath, "utf8");
  } catch {
    return { status: "missing", ...EMPTY };
  }

  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { status: "invalid", ...EMPTY };
  }

  const parsed = cuidarPrsStateSchema.safeParse(json);
  if (!parsed.success) {
    return { status: "invalid", ...EMPTY };
  }

  const entry = parsed.data.prs[`${repo}#${pr}`];
  const items: CuidarPrsDecisionItem[] = [];
  for (const rawItem of entry?.decisoes?.itens ?? []) {
    const item = cuidarPrsDecisionItemSchema.safeParse(rawItem);
    if (item.success) {
      items.push({ ...item.data, link: isHttpUrl(item.data.link) ? item.data.link : undefined });
    }
  }

  return {
    status: "ok",
    items,
    since: entry?.decisoes?.desde ?? null,
    seenCommentKeys: Object.keys(entry?.conversa ?? {})
  };
}
