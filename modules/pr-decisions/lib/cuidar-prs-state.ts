import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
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
  since?: string;
};

/** `CUIDAR_PRS_STATE_PATH` or `~/.local/state/cuidar-prs/estado.json`. */
export function getCuidarPrsStatePath(): string {
  const fromEnv = process.env.CUIDAR_PRS_STATE_PATH?.trim();
  return fromEnv || path.join(homedir(), ".local", "state", "cuidar-prs", "estado.json");
}

/** Decision items the routine stored for `<repo>#<pr>`. Missing or malformed state never throws. */
export async function readCuidarPrsDecisionItems(
  repo: string,
  pr: number,
  statePath: string = getCuidarPrsStatePath()
): Promise<CuidarPrsDecisionLookup> {
  let raw: string;
  try {
    raw = await readFile(statePath, "utf8");
  } catch {
    return { status: "missing", items: [] };
  }

  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { status: "invalid", items: [] };
  }

  const parsed = cuidarPrsStateSchema.safeParse(json);
  if (!parsed.success) {
    return { status: "invalid", items: [] };
  }

  const entry = parsed.data.prs[`${repo}#${pr}`];
  const items: CuidarPrsDecisionItem[] = [];
  for (const rawItem of entry?.decisoes?.itens ?? []) {
    const item = cuidarPrsDecisionItemSchema.safeParse(rawItem);
    if (item.success) {
      items.push({ ...item.data, link: isHttpUrl(item.data.link) ? item.data.link : undefined });
    }
  }

  const since = entry?.decisoes?.desde;
  return since ? { status: "ok", items, since } : { status: "ok", items };
}
