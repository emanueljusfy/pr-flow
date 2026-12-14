import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/modules/slack/lib/slack-config", async () => {
  const actual = await vi.importActual<typeof import("@/modules/slack/lib/slack-config")>(
    "@/modules/slack/lib/slack-config"
  );
  return {
    ...actual,
    getSlackBotTokenOrThrow: () => "xoxb-test"
  };
});

describe("slack-thread-channel-service", () => {
  const fetchMock = vi.fn();
  const GDC = "C0CCCPC3ALV";
  const OTHER = "C0OTHERCHAN";

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    delete process.env.SLACK_THREAD_TOOL_CHANNELS;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.SLACK_THREAD_TOOL_CHANNELS;
  });

  it("rejects a channel outside the allowlist without calling Slack", async () => {
    const { readSlackChannel, replyInSlackThread, addSlackChannelReaction, SlackThreadToolChannelError } =
      await import("@/modules/slack/lib/slack-thread-channel-service");

    const cases = [
      { name: "read", run: () => readSlackChannel({ channel: OTHER }) },
      {
        name: "reply",
        run: () => replyInSlackThread({ channel: OTHER, threadTs: "1.0", text: "Mergeada em 11-06-2026" })
      },
      {
        name: "react",
        run: () => addSlackChannelReaction({ channel: OTHER, timestamp: "1.0", name: "rocket" })
      }
    ] as const;

    for (const testCase of cases) {
      fetchMock.mockClear();
      await expect(testCase.run(), testCase.name).rejects.toBeInstanceOf(SlackThreadToolChannelError);
      expect(fetchMock, testCase.name).not.toHaveBeenCalled();
    }
  });

  it("honors SLACK_THREAD_TOOL_CHANNELS for the allowlist", async () => {
    process.env.SLACK_THREAD_TOOL_CHANNELS = `${OTHER}, C0EXTRA1`;
    const { readSlackChannel, SlackThreadToolChannelError } = await import(
      "@/modules/slack/lib/slack-thread-channel-service"
    );

    fetchMock.mockImplementation(async (url: string) => {
      const href = String(url);
      if (href.includes("conversations.history")) {
        return new Response(JSON.stringify({ ok: true, messages: [], has_more: false }), { status: 200 });
      }
      if (href.includes("chat.getPermalink")) {
        return new Response(JSON.stringify({ ok: true, permalink: "https://example.com/p" }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: false, error: "unexpected" }), { status: 200 });
    });

    await expect(readSlackChannel({ channel: OTHER })).resolves.toMatchObject({
      channel: OTHER,
      messageCount: 0
    });
    expect(fetchMock).toHaveBeenCalled();

    fetchMock.mockClear();
    await expect(readSlackChannel({ channel: GDC })).rejects.toBeInstanceOf(SlackThreadToolChannelError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reads history with pagination and joins thread replies", async () => {
    const { readSlackChannel } = await import("@/modules/slack/lib/slack-thread-channel-service");

    fetchMock.mockImplementation(async (url: string) => {
      const href = String(url);
      if (href.includes("conversations.history")) {
        if (!href.includes("cursor=")) {
          return new Response(
            JSON.stringify({
              ok: true,
              has_more: true,
              response_metadata: { next_cursor: "page2" },
              messages: [
                {
                  ts: "100.0",
                  user: "U1",
                  text: "PR aberta",
                  reply_count: 2,
                  reactions: [{ name: "eyes", count: 1 }]
                }
              ]
            }),
            { status: 200 }
          );
        }
        return new Response(
          JSON.stringify({
            ok: true,
            has_more: false,
            messages: [{ ts: "90.0", user: "U2", text: "sem thread", reply_count: 0 }]
          }),
          { status: 200 }
        );
      }
      if (href.includes("conversations.replies")) {
        return new Response(
          JSON.stringify({
            ok: true,
            has_more: false,
            messages: [
              { ts: "100.0", user: "U1", text: "PR aberta" },
              { ts: "100.1", user: "U3", text: "Mergeada em 10-06-2026" },
              { ts: "100.2", user: "U4", text: "ok" }
            ]
          }),
          { status: 200 }
        );
      }
      if (href.includes("chat.getPermalink")) {
        const ts = new URL(href).searchParams.get("message_ts");
        return new Response(JSON.stringify({ ok: true, permalink: `https://slack.example/${ts}` }), {
          status: 200
        });
      }
      return new Response(JSON.stringify({ ok: false, error: "unexpected" }), { status: 200 });
    });

    const result = await readSlackChannel({
      channel: GDC,
      oldest: "1",
      includeThreads: true
    });

    expect(result.truncated).toBe(false);
    expect(result.messageCount).toBe(2);
    expect(result.messages[0]).toMatchObject({
      ts: "100.0",
      user: "U1",
      text: "PR aberta",
      replyCount: 2,
      reactions: [{ name: "eyes", count: 1 }],
      permalink: "https://slack.example/100.0",
      replies: [
        { ts: "100.1", user: "U3", text: "Mergeada em 10-06-2026" },
        { ts: "100.2", user: "U4", text: "ok" }
      ]
    });
    expect(result.messages[1]).toMatchObject({ ts: "90.0", text: "sem thread" });
    expect(result.messages[1]?.replies).toBeUndefined();

    const historyCalls = fetchMock.mock.calls.filter(([url]) => String(url).includes("conversations.history"));
    expect(historyCalls).toHaveLength(2);
    const replyCalls = fetchMock.mock.calls.filter(([url]) => String(url).includes("conversations.replies"));
    expect(replyCalls).toHaveLength(1);
  });

  it("posts thread replies with thread_ts and without reply_broadcast", async () => {
    const { replyInSlackThread } = await import("@/modules/slack/lib/slack-thread-channel-service");

    fetchMock.mockImplementation(async (url: string) => {
      const href = String(url);
      if (href.includes("chat.postMessage")) {
        return new Response(JSON.stringify({ ok: true, channel: GDC, ts: "200.1" }), { status: 200 });
      }
      if (href.includes("chat.getPermalink")) {
        return new Response(JSON.stringify({ ok: true, permalink: "https://example.com/t" }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: false, error: "unexpected" }), { status: 200 });
    });

    const result = await replyInSlackThread({
      channel: GDC,
      threadTs: "200.0",
      text: "Mergeada em 11-06-2026"
    });

    expect(result).toEqual({
      ok: true,
      channel: GDC,
      ts: "200.1",
      permalink: "https://example.com/t"
    });

    const postCall = fetchMock.mock.calls.find(([url]) => String(url).includes("chat.postMessage"));
    expect(postCall).toBeDefined();
    const body = JSON.parse(String((postCall![1] as RequestInit).body));
    expect(body.thread_ts).toBe("200.0");
    expect(body.reply_broadcast).toBe(false);
    expect(body.unfurl_links).toBe(false);
    expect(body.unfurl_media).toBe(false);
  });

  it("treats already_reacted as success without throwing", async () => {
    const { addSlackChannelReaction } = await import("@/modules/slack/lib/slack-thread-channel-service");

    const cases: Array<{
      slackError?: string;
      expected: { added: boolean; alreadyReacted: boolean };
    }> = [
      { expected: { added: true, alreadyReacted: false } },
      { slackError: "already_reacted", expected: { added: false, alreadyReacted: true } }
    ];

    for (const testCase of cases) {
      fetchMock.mockReset();
      fetchMock.mockResolvedValue(
        new Response(
          JSON.stringify(
            testCase.slackError ? { ok: false, error: testCase.slackError } : { ok: true }
          ),
          { status: 200 }
        )
      );

      await expect(
        addSlackChannelReaction({ channel: GDC, timestamp: "1.0", name: ":rocket:" })
      ).resolves.toMatchObject({
        ok: true,
        name: "rocket",
        ...testCase.expected
      });
    }
  });
});
