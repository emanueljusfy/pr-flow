import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE, GET, POST } from "@/app/api/mcp/route";
import { PR_FLOW_MCP_INSTRUCTIONS, createPrFlowMcpServer } from "@/modules/mcp/lib/mcp-server";
import {
  ADD_SLACK_REACTION_DESCRIPTION,
  READ_SLACK_CHANNEL_DESCRIPTION,
  REPLY_IN_SLACK_THREAD_DESCRIPTION
} from "@/modules/mcp/lib/tools/slack-thread-tools";
import { SlackThreadToolChannelError } from "@/modules/slack/lib/slack-thread-channel-service";

const readSlackChannel = vi.fn();
const replyInSlackThread = vi.fn();
const addSlackChannelReaction = vi.fn();

vi.mock("@/modules/slack/lib/slack-thread-channel-service", async () => {
  const actual = await vi.importActual<typeof import("@/modules/slack/lib/slack-thread-channel-service")>(
    "@/modules/slack/lib/slack-thread-channel-service"
  );
  return {
    ...actual,
    readSlackChannel: (...args: unknown[]) => readSlackChannel(...args),
    replyInSlackThread: (...args: unknown[]) => replyInSlackThread(...args),
    addSlackChannelReaction: (...args: unknown[]) => addSlackChannelReaction(...args)
  };
});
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
vi.mock("@/modules/slack/lib/slack-private-message-service", () => ({
  sendPrivateSlackMessage: vi.fn()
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

describe("Slack thread MCP tools", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    readSlackChannel.mockResolvedValue({
      channel: "C0CCCPC3ALV",
      oldest: "1",
      includeThreads: true,
      truncated: false,
      messageCount: 0,
      messages: []
    });
    replyInSlackThread.mockResolvedValue({
      ok: true,
      channel: "C0CCCPC3ALV",
      ts: "2.0",
      permalink: "https://example.com/p"
    });
    addSlackChannelReaction.mockResolvedValue({
      ok: true,
      channel: "C0CCCPC3ALV",
      timestamp: "1.0",
      name: "rocket",
      added: true,
      alreadyReacted: false
    });
  });

  afterEach(() => {
    delete process.env.PR_FLOW_MCP_TOKEN;
  });

  it("registers the three tools and documents the allowlist", async () => {
    const client = await connectClient();
    const { tools } = await client.listTools();
    const byName = Object.fromEntries(tools.map((tool) => [tool.name, tool]));

    expect(byName.read_slack_channel?.description).toBe(READ_SLACK_CHANNEL_DESCRIPTION);
    expect(byName.reply_in_slack_thread?.description).toBe(REPLY_IN_SLACK_THREAD_DESCRIPTION);
    expect(byName.add_slack_reaction?.description).toBe(ADD_SLACK_REACTION_DESCRIPTION);

    expect(PR_FLOW_MCP_INSTRUCTIONS).toMatch(/read_slack_channel/);
    expect(PR_FLOW_MCP_INSTRUCTIONS).toMatch(/SLACK_THREAD_TOOL_CHANNELS/);
    expect(PR_FLOW_MCP_INSTRUCTIONS).toMatch(/post as the PR Flow bot/);
    createPrFlowMcpServer();
  });

  it("surfaces channel-not-allowed as a tool error", async () => {
    const cases = [
      {
        tool: "read_slack_channel",
        args: { channel: "C0OTHERCHAN" },
        mock: readSlackChannel
      },
      {
        tool: "reply_in_slack_thread",
        args: { channel: "C0OTHERCHAN", threadTs: "1.0", text: "Mergeada em 11-06-2026" },
        mock: replyInSlackThread
      },
      {
        tool: "add_slack_reaction",
        args: { channel: "C0OTHERCHAN", timestamp: "1.0", name: "rocket" },
        mock: addSlackChannelReaction
      }
    ] as const;

    const client = await connectClient();
    for (const testCase of cases) {
      testCase.mock.mockRejectedValueOnce(
        new SlackThreadToolChannelError(
          "Canal C0OTHERCHAN não está na lista permitida (SLACK_THREAD_TOOL_CHANNELS)."
        )
      );
      const result = await client.callTool({ name: testCase.tool, arguments: testCase.args });
      expect(result.isError, testCase.tool).toBe(true);
      expect(parseText(result).error, testCase.tool).toMatch(/SLACK_THREAD_TOOL_CHANNELS/);
    }
  });

  it("forwards successful calls to the service", async () => {
    const client = await connectClient();
    const cases: Array<{
      tool: string;
      args: Record<string, unknown>;
      mock: ReturnType<typeof vi.fn>;
    }> = [
      {
        tool: "read_slack_channel",
        args: { channel: "C0CCCPC3ALV", oldest: "10", includeThreads: false },
        mock: readSlackChannel
      },
      {
        tool: "reply_in_slack_thread",
        args: { channel: "C0CCCPC3ALV", threadTs: "1.0", text: "Mergeada em 11-06-2026" },
        mock: replyInSlackThread
      },
      {
        tool: "add_slack_reaction",
        args: { channel: "C0CCCPC3ALV", timestamp: "1.0", name: "rocket" },
        mock: addSlackChannelReaction
      }
    ];

    for (const testCase of cases) {
      const result = await client.callTool({ name: testCase.tool, arguments: testCase.args });
      expect(result.isError, testCase.tool).toBeFalsy();
      expect(testCase.mock, testCase.tool).toHaveBeenCalledWith(testCase.args);
    }
  });
});
