import { eq } from "drizzle-orm";
import { getDb } from "@/modules/db/lib/db";
import { slackPrivateMessageDedupe } from "@/modules/slack/lib/schema";

export type SlackPrivateMessageDedupeRecord = {
  dedupeKey: string;
  channel: string;
  ts: string;
  permalink: string | null;
  createdAt: Date;
};

export function findSlackPrivateMessageDedupe(dedupeKey: string): SlackPrivateMessageDedupeRecord | null {
  const db = getDb();
  const rows = db
    .select()
    .from(slackPrivateMessageDedupe)
    .where(eq(slackPrivateMessageDedupe.dedupeKey, dedupeKey))
    .limit(1)
    .all();
  const row = rows[0];
  if (!row) {
    return null;
  }
  return {
    dedupeKey: row.dedupeKey,
    channel: row.channel,
    ts: row.ts,
    permalink: row.permalink ?? null,
    createdAt: row.createdAt
  };
}

export function insertSlackPrivateMessageDedupe(input: {
  dedupeKey: string;
  channel: string;
  ts: string;
  permalink: string | null;
}): SlackPrivateMessageDedupeRecord {
  const db = getDb();
  const createdAt = new Date();
  db.insert(slackPrivateMessageDedupe)
    .values({
      dedupeKey: input.dedupeKey,
      channel: input.channel,
      ts: input.ts,
      permalink: input.permalink,
      createdAt
    })
    .onConflictDoNothing({ target: slackPrivateMessageDedupe.dedupeKey })
    .run();

  const stored = findSlackPrivateMessageDedupe(input.dedupeKey);
  if (!stored) {
    throw new Error(`Failed to store slack private message dedupe key: ${input.dedupeKey}`);
  }
  return stored;
}
