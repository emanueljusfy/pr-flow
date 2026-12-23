import * as z from "zod";
import {
  getSlackPermalink,
  postSlackMessage,
  addSlackReaction,
  SlackApiError
} from "@/modules/slack/lib/slack-client";
import {
  getSlackBotTokenOrThrow,
  isSlackThreadToolChannelAllowed
} from "@/modules/slack/lib/slack-config";

const SLACK_API_BASE = "https://slack.com/api";
const MAX_HISTORY_PAGES = 20;
const HISTORY_PAGE_SIZE = 200;
const DEFAULT_LOOKBACK_DAYS = 14;

export class SlackThreadToolChannelError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SlackThreadToolChannelError";
  }
}

const slackErrorFields = {
  ok: z.boolean(),
  error: z.string().optional(),
  needed: z.string().optional()
};

const cursorSchema = z.object({ next_cursor: z.string().optional() }).optional();

const reactionSchema = z.object({
  name: z.string(),
  count: z.number().optional()
});

const historyMessageSchema = z.object({
  ts: z.string(),
  thread_ts: z.string().optional(),
  user: z.string().optional(),
  text: z.string().optional(),
  reply_count: z.number().optional(),
  reactions: z.array(reactionSchema).optional()
});

const conversationsHistorySchema = z.object({
  ...slackErrorFields,
  messages: z.array(historyMessageSchema).optional(),
  has_more: z.boolean().optional(),
  response_metadata: cursorSchema
});

const conversationsRepliesSchema = conversationsHistorySchema;

type SlackErrorResponse = { ok: boolean; error?: string; needed?: string };

function assertAllowedChannel(channel: string): void {
  const trimmed = channel.trim();
  if (!isSlackThreadToolChannelAllowed(trimmed)) {
    throw new SlackThreadToolChannelError(
      `Canal ${trimmed} não está na lista permitida (SLACK_THREAD_TOOL_CHANNELS).`
    );
  }
}

function slackReadError(json: SlackErrorResponse, fallback: string): SlackApiError {
  switch (json.error) {
    case "missing_scope":
      return new SlackApiError(
        `O token do Slack não tem o escopo necessário${json.needed ? ` (${json.needed})` : ""}. Adicione channels:history (groups:history para canal privado) e reinstale o app.`,
        json.error
      );
    case "not_in_channel":
    case "channel_not_found":
      return new SlackApiError(
        "O bot não tem acesso ao canal do Slack. Convide o bot para o canal.",
        json.error
      );
    case "invalid_auth":
    case "token_revoked":
      return new SlackApiError("Token do Slack inválido ou revogado. Verifique SLACK_BOT_OAUTH_TOKEN.", json.error);
    default:
      return new SlackApiError(json.error ? `Slack: ${json.error}` : fallback, json.error);
  }
}

async function slackGet<T extends SlackErrorResponse>(
  method: string,
  params: URLSearchParams,
  schema: z.ZodType<T>,
  fallbackError: string
): Promise<T> {
  const token = getSlackBotTokenOrThrow();
  const response = await fetch(`${SLACK_API_BASE}/${method}?${params}`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  if (!response.ok) {
    throw new SlackApiError(`Slack API retornou HTTP ${response.status}.`);
  }

  const parsed = schema.safeParse(await response.json());
  if (!parsed.success) {
    throw new SlackApiError("Resposta inválida da API do Slack.");
  }
  if (!parsed.data.ok) {
    throw slackReadError(parsed.data, fallbackError);
  }
  return parsed.data;
}

export type SlackThreadReplyMessage = {
  ts: string;
  user: string | null;
  text: string;
};

export type SlackChannelToolMessage = {
  ts: string;
  user: string | null;
  text: string;
  reactions: Array<{ name: string; count: number }>;
  threadTs: string | null;
  replyCount: number;
  permalink: string | null;
  replies?: SlackThreadReplyMessage[];
};

export type ReadSlackChannelResult = {
  channel: string;
  oldest: string;
  includeThreads: boolean;
  truncated: boolean;
  messageCount: number;
  messages: SlackChannelToolMessage[];
};

function defaultOldestUnix(now = new Date()): string {
  return String((now.getTime() - DEFAULT_LOOKBACK_DAYS * 86_400_000) / 1000);
}

/** Reads replies of one thread (parent excluded). Allowed channels only. */
export async function readSlackThreadReplies(input: {
  channel: string;
  threadTs: string;
}): Promise<SlackThreadReplyMessage[]> {
  const channel = input.channel.trim();
  assertAllowedChannel(channel);
  return fetchThreadReplies(channel, input.threadTs.trim());
}

async function fetchThreadReplies(channel: string, threadTs: string): Promise<SlackThreadReplyMessage[]> {
  const replies: SlackThreadReplyMessage[] = [];
  let cursor: string | undefined;
  let pages = 0;

  do {
    const params = new URLSearchParams({
      channel,
      ts: threadTs,
      limit: String(HISTORY_PAGE_SIZE)
    });
    if (cursor) {
      params.set("cursor", cursor);
    }

    const page = await slackGet(
      "conversations.replies",
      params,
      conversationsRepliesSchema,
      "Falha ao ler as respostas da thread no Slack."
    );
    pages += 1;

    for (const message of page.messages ?? []) {
      if (message.ts === threadTs) {
        continue;
      }
      replies.push({
        ts: message.ts,
        user: message.user ?? null,
        text: message.text ?? ""
      });
    }

    cursor = page.has_more ? page.response_metadata?.next_cursor?.trim() || undefined : undefined;
    if (cursor && pages >= MAX_HISTORY_PAGES) {
      cursor = undefined;
    }
  } while (cursor);

  return replies;
}

/** Reads channel history (paginated). Only allowed channels; never calls Slack otherwise. */
export async function readSlackChannel(input: {
  channel: string;
  oldest?: string;
  includeThreads?: boolean;
  now?: Date;
}): Promise<ReadSlackChannelResult> {
  const channel = input.channel.trim();
  assertAllowedChannel(channel);

  const includeThreads = input.includeThreads ?? true;
  const oldest = input.oldest?.trim() || defaultOldestUnix(input.now);
  const messages: SlackChannelToolMessage[] = [];

  let cursor: string | undefined;
  let pages = 0;
  let truncated = false;

  do {
    const params = new URLSearchParams({
      channel,
      oldest,
      limit: String(HISTORY_PAGE_SIZE)
    });
    if (cursor) {
      params.set("cursor", cursor);
    }

    const page = await slackGet(
      "conversations.history",
      params,
      conversationsHistorySchema,
      "Falha ao ler o histórico do canal do Slack."
    );
    pages += 1;

    for (const message of page.messages ?? []) {
      const threadTs = message.thread_ts ?? message.ts;
      const replyCount = message.reply_count ?? 0;
      const entry: SlackChannelToolMessage = {
        ts: message.ts,
        user: message.user ?? null,
        text: message.text ?? "",
        reactions: (message.reactions ?? []).map((reaction) => ({
          name: reaction.name,
          count: reaction.count ?? 0
        })),
        threadTs,
        replyCount,
        permalink: null
      };

      if (includeThreads && replyCount > 0) {
        entry.replies = await fetchThreadReplies(channel, threadTs);
      }

      messages.push(entry);
    }

    cursor = page.has_more ? page.response_metadata?.next_cursor?.trim() || undefined : undefined;
    if (cursor && pages >= MAX_HISTORY_PAGES) {
      truncated = true;
      cursor = undefined;
    }
  } while (cursor);

  for (const message of messages) {
    message.permalink = await getSlackPermalink(channel, message.ts);
  }

  return {
    channel,
    oldest,
    includeThreads,
    truncated,
    messageCount: messages.length,
    messages
  };
}

export type ReplyInSlackThreadResult = {
  ok: true;
  channel: string;
  ts: string;
  permalink: string | null;
};

/** Posts a mrkdwn reply in a thread (no broadcast, unfurl off). */
export async function replyInSlackThread(input: {
  channel: string;
  threadTs: string;
  text: string;
}): Promise<ReplyInSlackThreadResult> {
  const channel = input.channel.trim();
  assertAllowedChannel(channel);

  const posted = await postSlackMessage({
    channel,
    text: input.text,
    threadTs: input.threadTs.trim(),
    unfurlLinks: false,
    unfurlMedia: false
  });

  const ts = posted.ts;
  if (!ts) {
    throw new SlackApiError("Resposta inválida da API do Slack (sem ts).");
  }

  const permalink = await getSlackPermalink(channel, ts);
  return { ok: true, channel, ts, permalink };
}

export type AddSlackChannelReactionResult = {
  ok: true;
  channel: string;
  timestamp: string;
  name: string;
  added: boolean;
  alreadyReacted: boolean;
};

/** Adds a reaction; already_reacted is success with added=false. */
export async function addSlackChannelReaction(input: {
  channel: string;
  timestamp: string;
  name: string;
}): Promise<AddSlackChannelReactionResult> {
  const channel = input.channel.trim();
  assertAllowedChannel(channel);

  const name = input.name.trim().replace(/^:|:$/g, "");
  const added = await addSlackReaction({
    channel,
    timestamp: input.timestamp.trim(),
    name
  });

  return {
    ok: true,
    channel,
    timestamp: input.timestamp.trim(),
    name,
    added,
    alreadyReacted: !added
  };
}
