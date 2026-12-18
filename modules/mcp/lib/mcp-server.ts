import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerArtifactTools } from "@/modules/mcp/lib/tools/artifact-tools";
import { registerKanbanTools } from "@/modules/mcp/lib/tools/kanban-tools";
import { registerPrCareTools } from "@/modules/mcp/lib/tools/pr-care-tools";
import { registerPrTools } from "@/modules/mcp/lib/tools/pr-tools";
import { registerPrivateMessageTools } from "@/modules/mcp/lib/tools/private-message-tools";
import { registerSlackThreadTools } from "@/modules/mcp/lib/tools/slack-thread-tools";
import { registerWhiteboardTools } from "@/modules/mcp/lib/tools/whiteboard-tools";

export const PR_FLOW_MCP_SERVER_NAME = "pr-flow";

export const PR_FLOW_MCP_INSTRUCTIONS = [
  "PR Flow is the user's local work hub. Tools read from its local cache (GitHub PRs synced every 10 min) and act on Slack through the app's own bot.",
  "Prefer list_my_prs / list_review_queue / get_pr for questions about the user's pull requests; call sync_prs only when the data looks outdated.",
  "share_pr_to_slack, send_pr_review_reminder and send_review_reminder_digest post messages the whole team sees: confirm with the user before calling them.",
  "send_private_message sends a DM only to the PR Flow owner; it is never visible to the team and does not need confirmation before sending.",
  "To remind reviewers of several PRs, prefer one send_review_reminder_digest over many send_pr_review_reminder calls.",
  "reviewers.dismissed lists people whose approval was dismissed (e.g. by a new push); they are also in reviewers.pending.",
  "To check whether a PR was already posted in the Slack channel (even by hand), use find_pr_in_slack.",
  "read_slack_channel, reply_in_slack_thread and add_slack_reaction only work on channels listed in SLACK_THREAD_TOOL_CHANNELS (default C0CCCPC3ALV / #squad-gdc-pr) and post as the PR Flow bot.",
  "The *_whiteboard_* tools edit the user's tldraw board (PR Flow /whiteboard), stored on the server; an open tab shows changes live. Read list_whiteboard_pages / list_whiteboard_shapes before editing. Coordinates are relative to the shape's parent; y grows downward.",
  "delete_whiteboard_page and clear_whiteboard_page erase the user's drawings: confirm with the user before calling them.",
  "To link a whiteboard page inside an artifact, write Markdown `[Page name](/whiteboard?page=<id>)` using the `url` from list_whiteboard_pages (or create/duplicate). The artifacts UI shows that link as a card; opening it goes to that page.",
  "The *_artifact_* tools manage the user's artifacts (PR Flow /artifacts): documents split into tabs, each tab is Markdown (GFM tables, `- [ ]` checklists, fenced code). An open page follows your writes live.",
  "Call get_artifact before edit_artifact: old_str must match the tab's text exactly and occur once. Use update_artifact only to rewrite a whole tab; every write is saved as a version the user can restore.",
  "delete_artifact erases the document with its tabs and versions: confirm with the user before calling it.",
  "The *_kanban_* tools manage the user's singleton kanban board (PR Flow /kanban): columns and cards with title, short description, and order. An open /kanban tab follows writes live.",
  "Call get_kanban before mutating. delete_kanban_column and delete_kanban_card are destructive: confirm with the user before calling them. A column with cards or the last column cannot be deleted.",
  "Messages and errors returned by the tools are in Brazilian Portuguese; answer the user in the language they use."
].join("\n");

/** Builds a fresh server per request (stateless Streamable HTTP). New tool groups register here. */
export function createPrFlowMcpServer(): McpServer {
  const server = new McpServer(
    { name: PR_FLOW_MCP_SERVER_NAME, version: "1.0.0" },
    { instructions: PR_FLOW_MCP_INSTRUCTIONS }
  );

  registerPrTools(server);
  registerPrCareTools(server);
  registerPrivateMessageTools(server);
  registerSlackThreadTools(server);
  registerWhiteboardTools(server);
  registerArtifactTools(server);
  registerKanbanTools(server);

  return server;
}
