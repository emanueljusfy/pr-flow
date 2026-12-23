import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import * as z from "zod";
import { errorToolResult, jsonToolResult } from "@/modules/mcp/lib/mcp-tool-result";
import { writeSystemLogFireAndForget } from "@/modules/observability/lib/system-logger";
import { sanitizeErrorForLog } from "@/modules/observability/lib/log-sanitize";
import { SlackApiError } from "@/modules/slack/lib/slack-client";
import { SlackConfigError } from "@/modules/slack/lib/slack-config";
import {
  SlackThreadToolChannelError,
  addSlackChannelReaction,
  readSlackChannel,
  replyInSlackThread
} from "@/modules/slack/lib/slack-thread-channel-service";

const MCP_SLACK_THREAD_LOG_SOURCE = "mcp:slack-thread";

const channelIdSchema = z
  .string()
  .trim()
  .min(1)
  .regex(/^[CG][A-Z0-9]+$/, "Use a Slack channel ID (e.g. C0CCCPC3ALV).");

const unixTsSchema = z
  .string()
  .trim()
  .min(1)
  .regex(/^\d+(\.\d+)?$/, "Use a Slack/Unix timestamp string.");

export const READ_SLACK_CHANNEL_DESCRIPTION =
  "Reads recent messages from an allowed Slack channel (conversations.history), including reactions and optional thread replies. Posts as the PR Flow bot; only channels in SLACK_THREAD_TOOL_CHANNELS.";

export const REPLY_IN_SLACK_THREAD_DESCRIPTION =
  "Replies in a Slack thread on an allowed channel (no channel broadcast, unfurl off). Posts as the PR Flow bot; only channels in SLACK_THREAD_TOOL_CHANNELS.";

export const ADD_SLACK_REACTION_DESCRIPTION =
  "Adds an emoji reaction to a Slack message on an allowed channel. Posts as the PR Flow bot; only channels in SLACK_THREAD_TOOL_CHANNELS. already_reacted is not an error.";

export const readSlackChannelInputSchema = {
  channel: channelIdSchema.describe("Slack channel ID (e.g. C0CCCPC3ALV for #squad-gdc-pr)."),
  oldest: unixTsSchema
    .optional()
    .describe("Oldest message Unix timestamp (string). Default: now minus 14 days."),
  includeThreads: z
    .boolean()
    .optional()
    .describe("When true (default), fetch conversations.replies for messages that have replies.")
};

export const replyInSlackThreadInputSchema = {
  channel: channelIdSchema.describe("Slack channel ID."),
  threadTs: unixTsSchema.describe("Parent message ts (thread_ts) to reply in."),
  text: z
    .string()
    .min(1)
    .max(4000)
    .describe("Reply body in Slack mrkdwn (1–4000 characters).")
};

export const addSlackReactionInputSchema = {
  channel: channelIdSchema.describe("Slack channel ID."),
  timestamp: unixTsSchema.describe("Message timestamp to react to."),
  name: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .regex(/^:?[a-z0-9_+-]+:?$/i, "Emoji name without requiring colons (e.g. rocket).")
    .describe("Emoji name without colons (e.g. rocket).")
};

function slackThreadToolError(error: unknown, fallback: string, details: Record<string, unknown>) {
  if (
    error instanceof SlackConfigError ||
    error instanceof SlackApiError ||
    error instanceof SlackThreadToolChannelError
  ) {
    writeSystemLogFireAndForget({
      level: error instanceof SlackApiError ? "error" : "warn",
      source: MCP_SLACK_THREAD_LOG_SOURCE,
      message: error.message,
      details
    });
    return errorToolResult(error.message);
  }
  writeSystemLogFireAndForget({
    level: "error",
    source: MCP_SLACK_THREAD_LOG_SOURCE,
    message: fallback,
    details: { ...details, error: sanitizeErrorForLog(error) }
  });
  return errorToolResult(fallback);
}

export function registerSlackThreadTools(server: McpServer): void {
  server.registerTool(
    "read_slack_channel",
    {
      title: "Read Slack channel messages",
      description: READ_SLACK_CHANNEL_DESCRIPTION,
      inputSchema: readSlackChannelInputSchema,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true }
    },
    async ({ channel, oldest, includeThreads }) => {
      try {
        const result = await readSlackChannel({ channel, oldest, includeThreads });
        return jsonToolResult(result);
      } catch (error) {
        return slackThreadToolError(error, "Não foi possível ler o canal do Slack.", { channel });
      }
    }
  );

  server.registerTool(
    "reply_in_slack_thread",
    {
      title: "Reply in Slack thread",
      description: REPLY_IN_SLACK_THREAD_DESCRIPTION,
      inputSchema: replyInSlackThreadInputSchema,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true }
    },
    async ({ channel, threadTs, text }) => {
      try {
        const result = await replyInSlackThread({ channel, threadTs, text });
        return jsonToolResult(result);
      } catch (error) {
        return slackThreadToolError(error, "Não foi possível responder na thread do Slack.", {
          channel,
          threadTs
        });
      }
    }
  );

  server.registerTool(
    "add_slack_reaction",
    {
      title: "Add Slack reaction",
      description: ADD_SLACK_REACTION_DESCRIPTION,
      inputSchema: addSlackReactionInputSchema,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true }
    },
    async ({ channel, timestamp, name }) => {
      try {
        const result = await addSlackChannelReaction({ channel, timestamp, name });
        return jsonToolResult(result);
      } catch (error) {
        return slackThreadToolError(error, "Não foi possível adicionar a reação no Slack.", {
          channel,
          timestamp,
          name
        });
      }
    }
  );
}
