import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import * as z from "zod";
import { errorToolResult, jsonToolResult } from "@/modules/mcp/lib/mcp-tool-result";
import { writeSystemLogFireAndForget } from "@/modules/observability/lib/system-logger";
import { sanitizeErrorForLog } from "@/modules/observability/lib/log-sanitize";
import { SlackApiError } from "@/modules/slack/lib/slack-client";
import { SlackConfigError } from "@/modules/slack/lib/slack-config";
import { slackLinkButtonsSchema } from "@/modules/slack/lib/slack-message-blocks";
import { sendPrivateSlackMessage } from "@/modules/slack/lib/slack-private-message-service";

const MCP_PRIVATE_MESSAGE_LOG_SOURCE = "mcp:private-message";

export const SEND_PRIVATE_MESSAGE_DESCRIPTION =
  "Sends a private Slack DM to the PR Flow owner only. Use for personal notices (pending decisions, routine summaries); never visible to the team. " +
  "Optional buttons add link buttons under the text (e.g. a button per PR opening the PR Flow decisions page " +
  "http://localhost:3847/prs/decisoes?repo=<repo>&pr=<number>&ids=D1,D2 so the owner posts the decision comment in one click).";

export const sendPrivateMessageInputSchema = {
  text: z
    .string()
    .min(1)
    .max(4000)
    .describe(
      "Message body. Slack mrkdwn by default (links as <url|label>); standard Markdown when markdown is true."
    ),
  markdown: z
    .boolean()
    .optional()
    .describe(
      "Render text as standard Markdown (Slack markdown block): tables, [label](url) links, **bold**. Use it for tables."
    ),
  buttons: slackLinkButtonsSchema
    .optional()
    .describe(
      "Link buttons shown under the text (up to 25): [{ text, url }], text 1-75 chars, url http(s) up to 3000 chars. Opening a button only opens the URL."
    ),
  threadTs: z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe("Reply in an existing DM thread."),
  dedupeKey: z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe(
      "If a message with this key was already sent, skip and return skipped: true (e.g. cuidar-prs:decisoes:YYYY-MM-DD)."
    )
};

function slackToolError(error: unknown, fallback: string, details: Record<string, unknown>) {
  if (error instanceof SlackConfigError || error instanceof SlackApiError) {
    writeSystemLogFireAndForget({
      level: error instanceof SlackApiError ? "error" : "warn",
      source: MCP_PRIVATE_MESSAGE_LOG_SOURCE,
      message: error.message,
      details
    });
    return errorToolResult(error.message);
  }
  writeSystemLogFireAndForget({
    level: "error",
    source: MCP_PRIVATE_MESSAGE_LOG_SOURCE,
    message: fallback,
    details: { ...details, error: sanitizeErrorForLog(error) }
  });
  return errorToolResult(fallback);
}

export function registerPrivateMessageTools(server: McpServer): void {
  server.registerTool(
    "send_private_message",
    {
      title: "Send private Slack DM to owner",
      description: SEND_PRIVATE_MESSAGE_DESCRIPTION,
      inputSchema: sendPrivateMessageInputSchema,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true }
    },
    async ({ text, threadTs, dedupeKey, markdown, buttons }) => {
      try {
        const result = await sendPrivateSlackMessage({ text, threadTs, dedupeKey, markdown, buttons });
        return jsonToolResult(result);
      } catch (error) {
        return slackToolError(error, "Não foi possível enviar a mensagem privada no Slack.", {
          hasDedupeKey: Boolean(dedupeKey)
        });
      }
    }
  );
}
