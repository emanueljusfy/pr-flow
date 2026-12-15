import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DELETE, GET, POST } from "@/app/api/mcp/route";
import { PR_FLOW_MCP_INSTRUCTIONS, createPrFlowMcpServer } from "@/modules/mcp/lib/mcp-server";
import { withKanbanTestDb } from "./kanban-test-db";

vi.mock("@/modules/observability/lib/system-logger", () => ({ writeSystemLogFireAndForget: vi.fn() }));

const routeFetch: typeof fetch = async (input, init) => {
  const request = new Request(input, init);
  const handler = { POST, GET, DELETE }[request.method as "POST" | "GET" | "DELETE"];
  return handler(request);
};

async function connectClient() {
  const client = new Client({ name: "test", version: "0.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL("http://localhost/api/mcp"), {
    fetch: routeFetch
  });
  await client.connect(transport);
  return client;
}

type CallResult = Awaited<ReturnType<Client["callTool"]>>;

function parseText(result: CallResult) {
  const [first] = result.content as Array<{ type: string; text: string }>;
  try {
    return JSON.parse(first!.text);
  } catch {
    return first!.text;
  }
}

async function call(client: Client, name: string, args: Record<string, unknown> = {}) {
  const result = await client.callTool({ name, arguments: args });
  if (result.isError) {
    throw new Error(`${name} failed: ${JSON.stringify(parseText(result))}`);
  }
  return parseText(result);
}

async function callError(client: Client, name: string, args: Record<string, unknown>): Promise<string> {
  let result: CallResult;
  try {
    result = await client.callTool({ name, arguments: args });
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  expect(result.isError, `${name} should fail`).toBe(true);
  return JSON.stringify(parseText(result));
}

describe("kanban MCP tools", () => {
  afterEach(() => {
    delete process.env.PR_FLOW_MCP_TOKEN;
    vi.clearAllMocks();
  });

  it("registers get_kanban and mutation tools", async () => {
    createPrFlowMcpServer();
    const client = await connectClient();
    const { tools } = await client.listTools();
    const names = tools.map((tool) => tool.name);
    for (const name of [
      "get_kanban",
      "create_kanban_column",
      "rename_kanban_column",
      "reorder_kanban_columns",
      "delete_kanban_column",
      "create_kanban_card",
      "update_kanban_card",
      "move_kanban_card",
      "delete_kanban_card"
    ]) {
      expect(names).toContain(name);
    }
  });

  it("get_kanban returns board shape", () =>
    withKanbanTestDb(async () => {
      const client = await connectClient();
      const board = await call(client, "get_kanban");
      expect(board.columns).toHaveLength(3);
      expect(board.columns[0]).toMatchObject({ name: "A fazer", position: 0, cards: [] });
    }));

  it("surfaces not found as tool error", () =>
    withKanbanTestDb(async () => {
      const client = await connectClient();
      const columnMessage = await callError(client, "rename_kanban_column", { id: "missing", name: "X" });
      expect(columnMessage).toMatch(/não encontrad/i);
      const cardMessage = await callError(client, "update_kanban_card", { id: "missing-card", title: "X" });
      expect(cardMessage).toMatch(/não encontrad/i);
    }));

  it("instructions require confirm before destructive kanban deletes", () => {
    expect(PR_FLOW_MCP_INSTRUCTIONS).toMatch(/\*_kanban_\*/);
    const kanbanDeleteLine = PR_FLOW_MCP_INSTRUCTIONS.split("\n").find(
      (line) => line.includes("delete_kanban_column") && line.includes("delete_kanban_card")
    );
    expect(kanbanDeleteLine).toBeDefined();
    expect(kanbanDeleteLine!.toLowerCase()).toMatch(/confirm/);
  });
});
