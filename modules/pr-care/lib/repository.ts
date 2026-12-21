import { and, desc, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import { getDb } from "@/modules/db/lib/db";
import {
  CARE_CONFIG_ID,
  CARE_ORPHAN_GRACE_MS,
  emptyCareGlobalState,
  type CareGlobalState,
  type CareOpenedCard,
  type CarePrState,
  type CareRoundStatus,
  type CareRoundTrigger,
  type CareState,
  type PrCareConfigDto,
  type PrCareRoundDto
} from "@/modules/pr-care/lib/domain";
import type { CareLiveGraph, CareLiveSnapshot } from "@/modules/pr-care/lib/live-graph";
import { prCareCards, prCareConfig, prCarePrs, prCareRounds, type PrCareConfigRow, type PrCareRoundRow } from "@/modules/pr-care/lib/schema";

function parseJson<T>(raw: string, fallback: T): T {
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as T) : fallback;
  } catch {
    return fallback;
  }
}

function toConfigDto(row: PrCareConfigRow): PrCareConfigDto {
  return {
    enabled: row.enabled,
    intervalMinutes: row.intervalMinutes,
    agentConcurrency: row.agentConcurrency,
    agentId: row.agentId,
    model: row.model,
    nextRunAt: row.nextRunAt.toISOString(),
    legacyImported: row.legacyImportedAt !== null,
    updatedAt: row.updatedAt.toISOString()
  };
}

function toRoundDto(row: PrCareRoundRow): PrCareRoundDto {
  return {
    id: row.id,
    trigger: row.trigger as CareRoundTrigger,
    status: row.status as CareRoundStatus,
    summary: row.summary,
    log: row.log,
    startedAt: row.startedAt.toISOString(),
    finishedAt: row.finishedAt ? row.finishedAt.toISOString() : null
  };
}

async function configRow(): Promise<PrCareConfigRow> {
  const db = getDb();
  const rows = await db.select().from(prCareConfig).where(eq(prCareConfig.id, CARE_CONFIG_ID)).limit(1);
  if (rows[0]) {
    return rows[0];
  }
  const now = new Date();
  await db.insert(prCareConfig).values({ id: CARE_CONFIG_ID, nextRunAt: now, updatedAt: now }).onConflictDoNothing();
  return configRow();
}

export async function getCareConfig(): Promise<PrCareConfigDto> {
  return toConfigDto(await configRow());
}

export type CareConfigPatch = Partial<{
  enabled: boolean;
  intervalMinutes: number;
  agentConcurrency: number;
  agentId: string;
  model: string;
  nextRunAt: Date;
  legacyImportedAt: Date;
}>;

export async function updateCareConfig(patch: CareConfigPatch): Promise<PrCareConfigDto> {
  await configRow();
  const rows = await getDb()
    .update(prCareConfig)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(prCareConfig.id, CARE_CONFIG_ID))
    .returning();
  return toConfigDto(rows[0]);
}

function normalizeGlobal(raw: Partial<CareGlobalState>): CareGlobalState {
  const empty = emptyCareGlobalState();
  return {
    epicFts: Array.isArray(raw.epicFts) ? raw.epicFts : empty.epicFts,
    outsideFts: Array.isArray(raw.outsideFts) ? raw.outsideFts : empty.outsideFts,
    laneDay: typeof raw.laneDay === "string" ? raw.laneDay : null,
    channel: {
      marked: Array.isArray(raw.channel?.marked) ? raw.channel.marked : [],
      tracked: Array.isArray(raw.channel?.tracked) ? raw.channel.tracked : [],
      lastReadAt: typeof raw.channel?.lastReadAt === "number" ? raw.channel.lastReadAt : 0
    }
  };
}

function normalizePrState(raw: Partial<CarePrState>): CarePrState {
  const next: CarePrState = { ...raw, threads: raw.threads ?? {}, conversation: raw.conversation ?? {} };
  // Missing `applying` migrates as none; empty/invalid claims drop on read.
  if (
    next.applying &&
    (!Array.isArray(next.applying.ids) ||
      next.applying.ids.length === 0 ||
      typeof next.applying.startedAt !== "string" ||
      (next.applying.source !== "decision" && next.applying.source !== "round"))
  ) {
    delete next.applying;
  }
  return next;
}

export async function loadCareState(): Promise<CareState> {
  const config = await configRow();
  const rows = await getDb().select().from(prCarePrs);
  return {
    global: normalizeGlobal(parseJson<Partial<CareGlobalState>>(config.globalState, {})),
    prs: Object.fromEntries(rows.map((row) => [row.key, normalizePrState(parseJson<Partial<CarePrState>>(row.state, {}))]))
  };
}

export async function loadCarePrState(key: string): Promise<CarePrState | null> {
  const rows = await getDb().select().from(prCarePrs).where(eq(prCarePrs.key, key)).limit(1);
  return rows[0] ? normalizePrState(parseJson<Partial<CarePrState>>(rows[0].state, {})) : null;
}

export type CareStateSaveScope = {
  /** PR keys to upsert. Omit to write every key in `state.prs`. */
  keys?: readonly string[];
  /** When false, leave `pr_care_config.global_state` untouched. Defaults to true. */
  global?: boolean;
};

export async function saveCareState(state: CareState, scope?: CareStateSaveScope): Promise<void> {
  await configRow();
  const db = getDb();
  const now = new Date();
  if (scope?.global !== false) {
    await db
      .update(prCareConfig)
      .set({ globalState: JSON.stringify(state.global), updatedAt: now })
      .where(eq(prCareConfig.id, CARE_CONFIG_ID));
  }
  const keys = scope?.keys ?? Object.keys(state.prs);
  for (const key of keys) {
    const value = state.prs[key];
    if (!value) {
      continue;
    }
    const json = JSON.stringify(value);
    await db
      .insert(prCarePrs)
      .values({ key, state: json, updatedAt: now })
      .onConflictDoUpdate({ target: prCarePrs.key, set: { state: json, updatedAt: now } });
  }
}

export async function insertCareRound(trigger: CareRoundTrigger, startedAt: Date): Promise<string> {
  const rows = await getDb()
    .insert(prCareRounds)
    .values({ trigger, status: "running", startedAt })
    .returning({ id: prCareRounds.id });
  return rows[0].id;
}

export async function updateCareRound(
  id: string,
  patch: Partial<{ status: CareRoundStatus; summary: string; log: string; finishedAt: Date; graph: string | null }>
): Promise<void> {
  await getDb().update(prCareRounds).set(patch).where(eq(prCareRounds.id, id));
}

export async function updateCareRoundGraph(id: string, graph: CareLiveGraph): Promise<void> {
  await updateCareRound(id, { graph: JSON.stringify(graph) });
}

/** Latest round that has a graph JSON, or the latest round with null graph when none published yet. */
export async function getLatestCareRoundSnapshot(): Promise<CareLiveSnapshot | null> {
  const rows = await getDb().select().from(prCareRounds).orderBy(desc(prCareRounds.startedAt)).limit(1);
  const row = rows[0];
  if (!row) {
    return null;
  }
  return {
    roundId: row.id,
    status: row.status as CareRoundStatus,
    graph: row.graph ? parseJson<CareLiveGraph | null>(row.graph, null) : null
  };
}

export async function listCareRounds(limit = 30, offset = 0): Promise<PrCareRoundDto[]> {
  const rows = await getDb()
    .select()
    .from(prCareRounds)
    .orderBy(desc(prCareRounds.startedAt))
    .limit(limit)
    .offset(offset);
  return rows.map(toRoundDto);
}

export async function countCareRounds(): Promise<number> {
  const rows = await getDb().select({ count: sql<number>`count(*)` }).from(prCareRounds);
  return Number(rows[0]?.count ?? 0);
}

/** True when a full (cron/manual) round is running. Decision-apply rows do not block the orchestrator. */
export async function hasRunningCareRound(): Promise<boolean> {
  const rows = await getDb()
    .select({ id: prCareRounds.id, trigger: prCareRounds.trigger })
    .from(prCareRounds)
    .where(eq(prCareRounds.status, "running"))
    .limit(20);
  return rows.some((row) => row.trigger === "cron" || row.trigger === "manual");
}

/**
 * Marks stale `running` rows failed. Call only when this process does not hold the in-memory round lock.
 * Rounds younger than `CARE_ORPHAN_GRACE_MS` stay running so a second process/HMR cannot kill a live round.
 */
export async function failOrphanCareRounds(now: Date): Promise<number> {
  const cutoff = new Date(now.getTime() - CARE_ORPHAN_GRACE_MS);
  const rows = await getDb()
    .update(prCareRounds)
    .set({ status: "failed", summary: "Rodada interrompida (processo reiniciado).", finishedAt: now })
    .where(and(eq(prCareRounds.status, "running"), lt(prCareRounds.startedAt, cutoff)))
    .returning({ id: prCareRounds.id });
  return rows.length;
}

export async function findCareCard(prKey: string, decisionId: string): Promise<CareOpenedCard | null> {
  const rows = await getDb()
    .select()
    .from(prCareCards)
    .where(and(eq(prCareCards.prKey, prKey), eq(prCareCards.decisionId, decisionId)))
    .limit(1);
  const row = rows[0];
  return row ? { prKey: row.prKey, decisionId: row.decisionId, jiraKey: row.jiraKey, summary: row.summary } : null;
}

export async function insertCareCard(card: CareOpenedCard, createdAt: Date): Promise<void> {
  await getDb().insert(prCareCards).values({ ...card, createdAt });
}

/** Every card the routine opened, oldest first. */
export async function listCareCards(): Promise<CareOpenedCard[]> {
  const rows = await getDb().select().from(prCareCards).orderBy(prCareCards.createdAt);
  return rows.map((row) => ({ prKey: row.prKey, decisionId: row.decisionId, jiraKey: row.jiraKey, summary: row.summary }));
}

/** Cards no round DM has listed yet. */
export async function listUnreportedCareCards(): Promise<CareOpenedCard[]> {
  const rows = await getDb().select().from(prCareCards).where(isNull(prCareCards.reportedAt)).orderBy(prCareCards.createdAt);
  return rows.map((row) => ({ prKey: row.prKey, decisionId: row.decisionId, jiraKey: row.jiraKey, summary: row.summary }));
}

export async function markCareCardsReported(jiraKeys: readonly string[], now: Date): Promise<void> {
  if (jiraKeys.length === 0) {
    return;
  }
  await getDb().update(prCareCards).set({ reportedAt: now }).where(inArray(prCareCards.jiraKey, [...jiraKeys]));
}
