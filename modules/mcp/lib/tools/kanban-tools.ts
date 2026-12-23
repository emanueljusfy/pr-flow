import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import * as z from "zod";
import {
  AGENT_ACTOR,
  KanbanError,
  createCard,
  createColumn,
  deleteCard,
  deleteColumn,
  getBoard,
  moveCard,
  renameColumn,
  reorderColumns,
  updateCard
} from "@/modules/kanban/lib/kanban-service";
import { errorToolResult, jsonToolResult } from "@/modules/mcp/lib/mcp-tool-result";
import { sanitizeErrorForLog } from "@/modules/observability/lib/log-sanitize";
import { writeSystemLogFireAndForget } from "@/modules/observability/lib/system-logger";

const MCP_KANBAN_LOG_SOURCE = "mcp:kanban";

const idSchema = z.string().describe("Id from get_kanban.");
const nameSchema = z.string().describe("1-200 characters.");
const titleSchema = z.string().describe("1-200 characters.");
const descriptionSchema = z.string().describe("Optional, up to 2000 characters.").optional();

function failure(tool: string, error: unknown): CallToolResult {
  if (error instanceof KanbanError) {
    return errorToolResult(error.message);
  }
  writeSystemLogFireAndForget({
    level: "error",
    source: MCP_KANBAN_LOG_SOURCE,
    message: `${tool} failed`,
    details: { error: sanitizeErrorForLog(error) }
  });
  return errorToolResult(error instanceof Error ? error.message : String(error));
}

function run(tool: string, fn: () => unknown): CallToolResult {
  try {
    return jsonToolResult(fn());
  } catch (error) {
    return failure(tool, error);
  }
}

const readAnnotations = { readOnlyHint: true, openWorldHint: false } as const;
const writeAnnotations = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const;
const destructiveAnnotations = { readOnlyHint: false, destructiveHint: true, openWorldHint: false } as const;

export function registerKanbanTools(server: McpServer): void {
  server.registerTool(
    "get_kanban",
    {
      title: "Get kanban board",
      description:
        "Returns the user's singleton kanban board (PR Flow /kanban): columns with nested cards, each with id, name/title, description, and position.",
      inputSchema: {},
      annotations: readAnnotations
    },
    async () => run("get_kanban", () => getBoard())
  );

  server.registerTool(
    "create_kanban_column",
    {
      title: "Create kanban column",
      description: "Creates a column on the kanban board. Optional `position` inserts at that index (0-based).",
      inputSchema: {
        name: nameSchema,
        position: z.number().int().min(0).optional()
      },
      annotations: writeAnnotations
    },
    async ({ name, position }) =>
      run("create_kanban_column", () => createColumn(AGENT_ACTOR, name, position))
  );

  server.registerTool(
    "rename_kanban_column",
    {
      title: "Rename kanban column",
      description: "Renames a kanban column by id.",
      inputSchema: { id: idSchema, name: nameSchema },
      annotations: writeAnnotations
    },
    async ({ id, name }) => run("rename_kanban_column", () => renameColumn(AGENT_ACTOR, id, name))
  );

  server.registerTool(
    "reorder_kanban_columns",
    {
      title: "Reorder kanban columns",
      description: "Sets column order to exactly `columnIds` (must list every column once).",
      inputSchema: { columnIds: z.array(z.string().min(1)).min(1) },
      annotations: writeAnnotations
    },
    async ({ columnIds }) => run("reorder_kanban_columns", () => reorderColumns(AGENT_ACTOR, columnIds))
  );

  server.registerTool(
    "delete_kanban_column",
    {
      title: "Delete kanban column",
      description:
        "Deletes an empty kanban column. Fails if the column still has cards or is the only column. Confirm with the user before calling.",
      inputSchema: { id: idSchema },
      annotations: destructiveAnnotations
    },
    async ({ id }) =>
      run("delete_kanban_column", () => {
        deleteColumn(AGENT_ACTOR, id);
        return { ok: true };
      })
  );

  server.registerTool(
    "create_kanban_card",
    {
      title: "Create kanban card",
      description: "Creates a card in a column. Optional `description` and `position` (0-based within the column).",
      inputSchema: {
        columnId: idSchema,
        title: titleSchema,
        description: descriptionSchema,
        position: z.number().int().min(0).optional()
      },
      annotations: writeAnnotations
    },
    async ({ columnId, title, description, position }) =>
      run("create_kanban_card", () => createCard(AGENT_ACTOR, columnId, title, description, position))
  );

  server.registerTool(
    "update_kanban_card",
    {
      title: "Update kanban card",
      description: "Updates a card's title and/or description.",
      inputSchema: {
        id: idSchema,
        title: titleSchema.optional(),
        description: descriptionSchema
      },
      annotations: writeAnnotations
    },
    async ({ id, title, description }) =>
      run("update_kanban_card", () => {
        if (title === undefined && description === undefined) {
          throw new KanbanError("invalid_body", "title or description required");
        }
        return updateCard(AGENT_ACTOR, id, { title, description });
      })
  );

  server.registerTool(
    "move_kanban_card",
    {
      title: "Move kanban card",
      description: "Moves a card to `columnId` at `position` (0-based within that column).",
      inputSchema: {
        id: idSchema,
        columnId: idSchema,
        position: z.number().int().min(0)
      },
      annotations: writeAnnotations
    },
    async ({ id, columnId, position }) =>
      run("move_kanban_card", () => moveCard(AGENT_ACTOR, id, columnId, position))
  );

  server.registerTool(
    "delete_kanban_card",
    {
      title: "Delete kanban card",
      description: "Deletes a kanban card. Confirm with the user before calling.",
      inputSchema: { id: idSchema },
      annotations: destructiveAnnotations
    },
    async ({ id }) =>
      run("delete_kanban_card", () => {
        deleteCard(AGENT_ACTOR, id);
        return { ok: true };
      })
  );
}
