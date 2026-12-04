import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { errorToolResult, jsonToolResult } from "@/modules/mcp/lib/mcp-tool-result";
import { writeSystemLogFireAndForget } from "@/modules/observability/lib/system-logger";
import { sanitizeErrorForLog } from "@/modules/observability/lib/log-sanitize";
import { SlackApiError } from "@/modules/slack/lib/slack-client";
import { SlackConfigError } from "@/modules/slack/lib/slack-config";
import { sendPrivateSlackMessage } from "@/modules/slack/lib/slack-private-message-service";

const MCP_PRIVATE_MESSAGE_LOG_SOURCE = "mcp:private-message";

export const SEND_PRIVATE_MESSAGE_DESCRIPTION =
  "Sends a private Slack DM to the PR Flow owner only. Use for personal notices (pending decisions, routine summaries); never visible to the team.";

export const sendPrivateMessageInputSchema = {
  text: z
    .string()
    .min(1)
    .max(4000)
    .describe("Message body in Slack mrkdwn. Links as <url|label>."),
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
    async ({ text, threadTs, dedupeKey }) => {
      try {
        const result = await sendPrivateSlackMessage({ text, threadTs, dedupeKey });
        return jsonToolResult(result);
      } catch (error) {
        return slackToolError(error, "Não foi possível enviar a mensagem privada no Slack.", {
          hasDedupeKey: Boolean(dedupeKey)
        });
      }
    }
  );
}
