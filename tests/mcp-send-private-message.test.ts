import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE, GET, POST } from "@/app/api/mcp/route";
import {
  PR_FLOW_MCP_INSTRUCTIONS,
  createPrFlowMcpServer
} from "@/modules/mcp/lib/mcp-server";
import { SEND_PRIVATE_MESSAGE_DESCRIPTION } from "@/modules/mcp/lib/tools/private-message-tools";
import { SlackApiError } from "@/modules/slack/lib/slack-client";
import { SlackConfigError } from "@/modules/slack/lib/slack-config";

const sendPrivateSlackMessage = vi.fn();

vi.mock("@/modules/slack/lib/slack-private-message-service", () => ({
  sendPrivateSlackMessage: (...args: unknown[]) => sendPrivateSlackMessage(...args)
}));
vi.mock("@/modules/observability/lib/system-logger", () => ({ writeSystemLogFireAndForget: vi.fn() }));
vi.mock("@/modules/prs/lib/pr-read-service", () => ({
  getMonitorFromCache: vi.fn(),
  getReviewerQueueFromCache: vi.fn()
}));
vi.mock("@/modules/prs/lib/pr-sync-service", () => ({ syncPrCache: vi.fn() }));
vi.mock("@/modules/slack/lib/slack-pr-share-service", () => ({
  SlackPrShareError: class SlackPrShareError extends Error {},
  sharePrToSlackChannel: vi.fn()
}));
vi.mock("@/modules/prs/lib/pr-slack-share-repository", () => ({
  recordPrSlackShare: vi.fn(),
  getPrSlackShareThreadByUrl: vi.fn()
}));
vi.mock("@/modules/prs/lib/pr-review-reminder-service", () => ({ postPrReviewReminder: vi.fn() }));
vi.mock("@/modules/prs/lib/pr-review-reminder-schedule-service", () => ({
  schedulePrReviewReminderAfterSend: vi.fn(),
  cancelPrReviewReminderSchedule: vi.fn()
}));
vi.mock("@/modules/prs/lib/pr-review-reminder-digest-service", () => ({
  renderPrReviewReminderDigest: vi.fn(),
  postPrReviewReminderDigest: vi.fn()
}));
vi.mock("@/modules/slack/lib/slack-channel-history", () => ({
  findPrMentionsInSlackChannel: vi.fn()
}));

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

function parseText(result: Awaited<ReturnType<Client["callTool"]>>) {
  const [first] = result.content as Array<{ type: string; text: string }>;
  return JSON.parse(first!.text);
}

describe("send_private_message MCP tool", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sendPrivateSlackMessage.mockResolvedValue({
      ok: true,
      skipped: false,
      channel: "D1",
      ts: "1.1",
      permalink: "https://example.com/p"
    });
  });

  afterEach(() => {
    delete process.env.PR_FLOW_MCP_TOKEN;
  });

  it("input schema has no destination user or channel", async () => {
    const client = await connectClient();
    const { tools } = await client.listTools();
    const tool = tools.find((entry) => entry.name === "send_private_message");
    expect(tool).toBeDefined();
    const props = tool!.inputSchema.properties ?? {};
    expect(Object.keys(props).sort()).toEqual(["buttons", "dedupeKey", "markdown", "text", "threadTs"].sort());
    expect(props).not.toHaveProperty("user");
    expect(props).not.toHaveProperty("userId");
    expect(props).not.toHaveProperty("channel");
    expect(props).not.toHaveProperty("channelId");
  });

  it("rejects empty or oversized text", async () => {
    const client = await connectClient();
    const cases: Array<{ text: string; shouldFail: boolean }> = [
      { text: "", shouldFail: true },
      { text: "x".repeat(4001), shouldFail: true },
      { text: "x", shouldFail: false },
      { text: "x".repeat(4000), shouldFail: false }
    ];

    for (const testCase of cases) {
      sendPrivateSlackMessage.mockClear();
      let result: Awaited<ReturnType<Client["callTool"]>>;
      try {
        result = await client.callTool({
          name: "send_private_message",
          arguments: { text: testCase.text }
        });
      } catch (error) {
        expect(testCase.shouldFail, `text length ${testCase.text.length}`).toBe(true);
        expect(sendPrivateSlackMessage).not.toHaveBeenCalled();
        continue;
      }

      if (testCase.shouldFail) {
        expect(result.isError, `text length ${testCase.text.length}`).toBe(true);
        expect(sendPrivateSlackMessage).not.toHaveBeenCalled();
      } else {
        expect(result.isError, `text length ${testCase.text.length}`).toBeFalsy();
        expect(sendPrivateSlackMessage).toHaveBeenCalledWith(
          expect.objectContaining({ text: testCase.text })
        );
      }
    }
  });

  it("passes markdown through to the service", async () => {
    const client = await connectClient();
    const cases: Array<{ args: Record<string, unknown>; expected: boolean | undefined }> = [
      { args: { text: "| a |\n|---|\n| 1 |", markdown: true }, expected: true },
      { args: { text: "plain", markdown: false }, expected: false },
      { args: { text: "plain" }, expected: undefined }
    ];
    for (const testCase of cases) {
      sendPrivateSlackMessage.mockClear();
      const result = await client.callTool({ name: "send_private_message", arguments: testCase.args });
      expect(result.isError, JSON.stringify(testCase.args)).toBeFalsy();
      expect(sendPrivateSlackMessage.mock.calls[0]![0].markdown, JSON.stringify(testCase.args)).toBe(
        testCase.expected
      );
    }
  });

  it("passes buttons through to the service", async () => {
    const client = await connectClient();
    const buttons = [
      { text: "Decidir jusfy-lawsuit#555", url: "http://localhost:3847/prs/decisoes?repo=jusfy-lawsuit&pr=555&ids=D1,D2" },
      { text: "Abrir PR", url: "https://github.com/jusfy/jusfy-lawsuit/pull/555" }
    ];
    const cases: Array<{ args: Record<string, unknown>; expected: unknown }> = [
      { args: { text: "decisões", buttons }, expected: buttons },
      { args: { text: "decisões", markdown: true, buttons: [] }, expected: [] },
      { args: { text: "decisões" }, expected: undefined }
    ];
    for (const testCase of cases) {
      sendPrivateSlackMessage.mockClear();
      const result = await client.callTool({ name: "send_private_message", arguments: testCase.args });
      expect(result.isError, JSON.stringify(testCase.args)).toBeFalsy();
      expect(sendPrivateSlackMessage.mock.calls[0]![0].buttons, JSON.stringify(testCase.args)).toEqual(
        testCase.expected
      );
    }
  });

  it("rejects invalid buttons without calling the service", async () => {
    const client = await connectClient();
    const ok = { text: "Abrir", url: "https://example.com" };
    const cases: Array<{ label: string; buttons: unknown }> = [
      { label: "empty text", buttons: [{ text: "", url: "https://example.com" }] },
      { label: "text over 75", buttons: [{ text: "x".repeat(76), url: "https://example.com" }] },
      { label: "non-http url", buttons: [{ text: "x", url: "javascript:alert(1)" }] },
      { label: "url over 3000", buttons: [{ text: "x", url: `https://example.com/${"a".repeat(3000)}` }] },
      { label: "more than 25", buttons: Array.from({ length: 26 }, () => ok) },
      { label: "missing url", buttons: [{ text: "x" }] }
    ];
    for (const testCase of cases) {
      sendPrivateSlackMessage.mockClear();
      let isError = false;
      try {
        const result = await client.callTool({
          name: "send_private_message",
          arguments: { text: "hi", buttons: testCase.buttons }
        });
        isError = Boolean(result.isError);
      } catch {
        isError = true;
      }
      expect(isError, testCase.label).toBe(true);
      expect(sendPrivateSlackMessage, testCase.label).not.toHaveBeenCalled();
    }
  });

  it("surfaces owner config error as tool error", async () => {
    sendPrivateSlackMessage.mockRejectedValue(
      new SlackConfigError("Configure SLACK_OWNER_USER_ID no .env ou faça login no GitHub.")
    );
    const client = await connectClient();
    const result = await client.callTool({
      name: "send_private_message",
      arguments: { text: "hi" }
    });
    expect(result.isError).toBe(true);
    expect(parseText(result).error).toMatch(/SLACK_OWNER_USER_ID/);
  });

  it("surfaces SlackApiError as tool error", async () => {
    sendPrivateSlackMessage.mockRejectedValue(
      new SlackApiError(
        "O token do Slack não tem permissão chat:write ou im:write. Adicione os escopos e reinstale o app.",
        "missing_scope"
      )
    );
    const client = await connectClient();
    const result = await client.callTool({
      name: "send_private_message",
      arguments: { text: "hi" }
    });
    expect(result.isError).toBe(true);
    expect(parseText(result).error).toMatch(/im:write/);
  });

  it("registers description without confirm-before-send", async () => {
    const client = await connectClient();
    const { tools } = await client.listTools();
    const tool = tools.find((entry) => entry.name === "send_private_message");
    expect(tool?.description).toBe(SEND_PRIVATE_MESSAGE_DESCRIPTION);
    expect(tool?.description).toMatch(
      /^Sends a private Slack DM to the PR Flow owner only\. Use for personal notices \(pending decisions, routine summaries\); never visible to the team\./
    );
    expect(tool?.description).toContain("/prs/decisoes?repo=<repo>&pr=<number>&ids=D1,D2");

    expect(PR_FLOW_MCP_INSTRUCTIONS).toContain("send_private_message");
    expect(PR_FLOW_MCP_INSTRUCTIONS).toMatch(/does not need confirmation before sending/);
    const confirmLine = PR_FLOW_MCP_INSTRUCTIONS.split("\n").find((line) =>
      line.includes("confirm with the user before calling them")
    );
    expect(confirmLine).toBeDefined();
    expect(confirmLine).not.toContain("send_private_message");

    // Ensure the factory still wires the tool (smoke).
    createPrFlowMcpServer();
  });
});
