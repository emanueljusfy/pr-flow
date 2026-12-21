import { integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const prCareConfig = sqliteTable("pr_care_config", {
  id: text("id").primaryKey().default("default"),
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(false),
  intervalMinutes: integer("interval_minutes").notNull().default(5),
  agentConcurrency: integer("agent_concurrency").notNull().default(5),
  agentId: text("agent_id").notNull().default("kiro"),
  model: text("model").notNull().default("claude-sonnet-5-5"),
  /** JSON `CareGlobalState`: epic lists, daily lane check and channel bookkeeping. */
  globalState: text("global_state").notNull().default("{}"),
  legacyImportedAt: integer("legacy_imported_at", { mode: "timestamp_ms" }),
  nextRunAt: integer("next_run_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull()
});

export const prCarePrs = sqliteTable("pr_care_prs", {
  /** `<repo>#<number>` */
  key: text("key").primaryKey(),
  /** JSON `CarePrState`. */
  state: text("state").notNull().default("{}"),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull()
});

export const prCareRounds = sqliteTable("pr_care_rounds", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  trigger: text("trigger").notNull(),
  status: text("status").notNull(),
  summary: text("summary").notNull().default(""),
  log: text("log").notNull().default(""),
  /** JSON `CareLiveGraph` for the agent flowchart; null on rounds that never published one. */
  graph: text("graph"),
  startedAt: integer("started_at", { mode: "timestamp_ms" }).notNull(),
  finishedAt: integer("finished_at", { mode: "timestamp_ms" })
});

/** Jira cards the routine opened for a decision the owner accepted: one per PR and decision. */
export const prCareCards = sqliteTable(
  "pr_care_cards",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    prKey: text("pr_key").notNull(),
    decisionId: text("decision_id").notNull(),
    jiraKey: text("jira_key").notNull(),
    summary: text("summary").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    /** Set once a round DM listed the card. */
    reportedAt: integer("reported_at", { mode: "timestamp_ms" })
  },
  (table) => [uniqueIndex("pr_care_cards_pr_decision_idx").on(table.prKey, table.decisionId)]
);

export type PrCareConfigRow = typeof prCareConfig.$inferSelect;
export type PrCareRoundRow = typeof prCareRounds.$inferSelect;
