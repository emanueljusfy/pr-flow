import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

/** First successful send_private_message per dedupe key (survives process restart). */
export const slackPrivateMessageDedupe = sqliteTable("slack_private_message_dedupe", {
  dedupeKey: text("dedupe_key").primaryKey(),
  channel: text("channel").notNull(),
  ts: text("ts").notNull(),
  permalink: text("permalink"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date())
});

export type SlackPrivateMessageDedupeRow = typeof slackPrivateMessageDedupe.$inferSelect;
