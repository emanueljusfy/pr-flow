import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/modules/slack/lib/slack-config", () => ({
  getSlackBotTokenOrThrow: () => "xoxb-test"
}));

describe("postSlackMessage", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockImplementation(
      async () => new Response(JSON.stringify({ ok: true, channel: "D1", ts: "1.1" }), { status: 200 })
    );
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("sends a markdown block only when markdown is true", async () => {
    const { postSlackMessage } = await import("@/modules/slack/lib/slack-client");
    const table = "| a | b |\n|---|---|\n| 1 | 2 |";
    const cases: Array<{ markdown: boolean | undefined; blocks: unknown }> = [
      { markdown: true, blocks: [{ type: "markdown", text: table }] },
      { markdown: false, blocks: undefined },
      { markdown: undefined, blocks: undefined }
    ];

    for (const testCase of cases) {
      fetchMock.mockClear();
      await postSlackMessage({ channel: "D1", text: table, markdown: testCase.markdown });

      const [url, init] = fetchMock.mock.calls[0]!;
      const body = JSON.parse(String((init as RequestInit).body));
      expect(url, String(testCase.markdown)).toBe("https://slack.com/api/chat.postMessage");
      expect(body.text, String(testCase.markdown)).toBe(table);
      expect(body.blocks, String(testCase.markdown)).toEqual(testCase.blocks);
    }
  });

  it("sends text block plus actions block when buttons are given", async () => {
    const { postSlackMessage } = await import("@/modules/slack/lib/slack-client");
    const buttons = [
      { text: "Decidir", url: "http://localhost:3847/prs/decisoes?repo=r&pr=1&ids=D1" },
      { text: "Abrir PR", url: "https://github.com/jusfy/r/pull/1" }
    ];
    const actions = {
      type: "actions",
      elements: [
        {
          type: "button",
          text: { type: "plain_text", text: "Decidir", emoji: true },
          url: buttons[0]!.url,
          action_id: "link_button_0"
        },
        {
          type: "button",
          text: { type: "plain_text", text: "Abrir PR", emoji: true },
          url: buttons[1]!.url,
          action_id: "link_button_1"
        }
      ]
    };
    const cases: Array<{ markdown: boolean | undefined; blocks: unknown }> = [
      { markdown: true, blocks: [{ type: "markdown", text: "*oi*" }, actions] },
      { markdown: undefined, blocks: [{ type: "section", text: { type: "mrkdwn", text: "*oi*" } }, actions] }
    ];

    for (const testCase of cases) {
      fetchMock.mockClear();
      await postSlackMessage({ channel: "D1", text: "*oi*", markdown: testCase.markdown, buttons });
      const body = JSON.parse(String((fetchMock.mock.calls[0]![1] as RequestInit).body));
      expect(body.text, String(testCase.markdown)).toBe("*oi*");
      expect(body.blocks, String(testCase.markdown)).toEqual(testCase.blocks);
    }
  });

  it("sets thread_ts and reply_broadcast false when replying in a thread", async () => {
    const { postSlackMessage } = await import("@/modules/slack/lib/slack-client");
    const cases: Array<{ threadTs?: string; expectThread: boolean }> = [
      { threadTs: "123.456", expectThread: true },
      { threadTs: undefined, expectThread: false }
    ];

    for (const testCase of cases) {
      fetchMock.mockClear();
      await postSlackMessage({ channel: "C1", text: "hi", threadTs: testCase.threadTs });
      const body = JSON.parse(String((fetchMock.mock.calls[0]![1] as RequestInit).body));
      if (testCase.expectThread) {
        expect(body.thread_ts).toBe("123.456");
        expect(body.reply_broadcast).toBe(false);
      } else {
        expect(body.thread_ts).toBeUndefined();
        expect(body.reply_broadcast).toBeUndefined();
      }
    }
  });
});

