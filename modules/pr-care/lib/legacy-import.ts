import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { emptyCareGlobalState, type CarePrState, type CareState } from "@/modules/pr-care/lib/domain";

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const text = (value: unknown): string | undefined => (typeof value === "string" && value ? value : undefined);
const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);

function record<T>(value: unknown, keep: (item: unknown) => item is T): Record<string, T> {
  return isObject(value) ? (Object.fromEntries(Object.entries(value).filter(([, item]) => keep(item))) as Record<string, T>) : {};
}

function legacyPr(raw: Json): CarePrState {
  const state: CarePrState = {
    url: text(raw.url),
    sha: text(raw.sha),
    threads: record(raw.threads, (item): item is number => typeof item === "number"),
    conversation: record(raw.conversa, (item): item is string => typeof item === "string"),
    conflictSha: text(raw.conflito_sha),
    changesRequestedSha: text(raw.mudancas_pedidas_sha),
    hygieneSha: text(raw.higiene_sha),
    noFtSha: text(raw.sem_ft_sha),
    readySha: text(raw.pronto_sha),
    laneSeen: text(raw.raia_visto)?.replace(/\|(True|False)$/, (_, flag: string) => `|${flag.toLowerCase()}`),
    last: text(raw.ultima),
    closed: raw.fechado === true ? true : undefined
  };
  if (isObject(raw.ci_visto) && text(raw.ci_visto.sha)) {
    state.ciSeen = { sha: text(raw.ci_visto.sha)!, failures: strings(raw.ci_visto.falhas) };
  }
  if (isObject(raw.decisoes) && Array.isArray(raw.decisoes.itens)) {
    const items = raw.decisoes.itens.filter(isObject).flatMap((item) => {
      const id = text(item.id)?.toUpperCase();
      const what = text(item.o_que);
      return id && /^D\d+$/.test(id) && what ? [{ id, what, link: text(item.link), proposal: text(item.proposta) }] : [];
    });
    if (items.length > 0) {
      state.decisions = {
        items,
        since: text(raw.decisoes.desde) ?? null,
        remindedOn: text(raw.decisoes.lembrado) ?? null,
        lastId: Math.max(
          typeof raw.decisoes.ultimo_id === "number" ? raw.decisoes.ultimo_id : 0,
          ...items.map((item) => Number(item.id.slice(1)))
        )
      };
    }
  }
  return JSON.parse(JSON.stringify(state)) as CarePrState;
}

/** State of the old `cuidar-prs` skill (`estado.json` + `canal.json`) in the shape this module stores. */
export function convertLegacyCareState(estado: unknown, canal: unknown): CareState {
  const state: CareState = { global: emptyCareGlobalState(), prs: {} };
  if (isObject(estado)) {
    state.global.epicFts = strings(estado.fts_epico);
    state.global.outsideFts = strings(estado.fts_fora);
    state.global.laneDay = text(estado.raia_dia) ?? null;
    if (isObject(estado.prs)) {
      for (const [key, value] of Object.entries(estado.prs)) {
        if (isObject(value)) {
          state.prs[key] = legacyPr(value);
        }
      }
    }
  }
  if (isObject(canal)) {
    state.global.channel = {
      marked: strings(canal.marcadas),
      tracked: strings(canal.acompanhados),
      lastReadAt: typeof canal.ultima_leitura === "number" ? canal.ultima_leitura : 0
    };
  }
  return state;
}

export function legacyCareStateDir(): string {
  return process.env.CUIDAR_PRS_STATE_DIR?.trim() || path.join(homedir(), ".local", "state", "cuidar-prs");
}

async function readJson(file: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch {
    return null;
  }
}

/** Null when the old skill never ran on this machine. */
export async function readLegacyCareState(dir: string = legacyCareStateDir()): Promise<CareState | null> {
  const estado = await readJson(path.join(dir, "estado.json"));
  const canal = await readJson(path.join(dir, "canal.json"));
  return estado === null && canal === null ? null : convertLegacyCareState(estado, canal);
}
