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

describe("findPrMentionsInSlackChannel", () => {
  const fetchMock = vi.fn();
  const CHANNEL = "C0CCCPC3ALV";
  const PR_URL = "https://github.com/jusfy/jusfy-lawsuit-front/pull/258";
  const OTHER_PR = "https://github.com/jusfy/jusfy-front/pull/4070";
  const NOW = new Date("2026-03-15T12:00:00.000Z");

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function jsonOk(body: unknown): Response {
    return new Response(JSON.stringify(body), { status: 200 });
  }

  it("finds a PR link in a thread reply and returns the parent thread_ts", async () => {
    const { findPrMentionsInSlackChannel, clearSlackChannelIdCache } = await import(
      "@/modules/slack/lib/slack-channel-history"
    );
    clearSlackChannelIdCache();

    const parentTs = "1797345323.004389";
    const replyTs = "1797345400.100000";

    fetchMock.mockImplementation(async (url: string) => {
      const href = String(url);
      if (href.includes("conversations.history")) {
        return jsonOk({
          ok: true,
          has_more: false,
          messages: [
            {
              ts: parentTs,
              user: "U1",
              text: "<@grupo> FT-9999 - task title - https://jusfy.atlassian.net/browse/FT-9999",
              reply_count: 2
            }
          ]
        });
      }
      if (href.includes("conversations.replies")) {
        expect(new URL(href).searchParams.get("ts")).toBe(parentTs);
        return jsonOk({
          ok: true,
          has_more: false,
          messages: [
            { ts: parentTs, user: "U1", text: "parent" },
            { ts: replyTs, user: "U2", text: `PR: ${PR_URL}`, thread_ts: parentTs },
            { ts: "1797345410.200000", user: "U3", text: "ok", thread_ts: parentTs }
          ]
        });
      }
      if (href.includes("chat.getPermalink")) {
        const ts = new URL(href).searchParams.get("message_ts");
        return jsonOk({ ok: true, permalink: `https://slack.example/${ts}` });
      }
      return jsonOk({ ok: false, error: "unexpected" });
    });

    const result = await findPrMentionsInSlackChannel({
      channel: CHANNEL,
      urls: [PR_URL],
      lookbackDays: 1,
      now: NOW
    });

    expect(result.channelId).toBe(CHANNEL);
    expect(result.truncated).toBe(false);
    expect(result.scannedMessages).toBe(3);
    const mentions = result.mentionsByUrl.get(PR_URL) ?? [];
    expect(mentions).toHaveLength(1);
    expect(mentions[0]).toMatchObject({
      ts: replyTs,
      threadTs: parentTs,
      user: "U2",
      permalink: `https://slack.example/${replyTs}`
    });
    expect(mentions[0]?.text).toContain(PR_URL);

    const replyCalls = fetchMock.mock.calls.filter(([url]) => String(url).includes("conversations.replies"));
    expect(replyCalls).toHaveLength(1);
  });

  it("still finds a PR link in a top-level message without calling replies", async () => {
    const { findPrMentionsInSlackChannel, clearSlackChannelIdCache } = await import(
      "@/modules/slack/lib/slack-channel-history"
    );
    clearSlackChannelIdCache();

    fetchMock.mockImplementation(async (url: string) => {
      const href = String(url);
      if (href.includes("conversations.history")) {
        return jsonOk({
          ok: true,
          has_more: false,
          messages: [
            { ts: "100.0", user: "U9", text: `Review please ${OTHER_PR}`, reply_count: 0 },
            { ts: "90.0", user: "U8", text: "unrelated", reply_count: 0 }
          ]
        });
      }
      if (href.includes("chat.getPermalink")) {
        const ts = new URL(href).searchParams.get("message_ts");
        return jsonOk({ ok: true, permalink: `https://slack.example/${ts}` });
      }
      return jsonOk({ ok: false, error: "unexpected" });
    });

    const result = await findPrMentionsInSlackChannel({
      channel: CHANNEL,
      urls: [OTHER_PR],
      lookbackDays: 7,
      now: NOW
    });

    expect(result.scannedMessages).toBe(2);
    const mentions = result.mentionsByUrl.get(OTHER_PR) ?? [];
    expect(mentions).toHaveLength(1);
    expect(mentions[0]).toMatchObject({
      ts: "100.0",
      threadTs: "100.0",
      user: "U9"
    });
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes("conversations.replies"))).toBe(false);
  });

  it("orders mentions newest first when hits span parent and reply", async () => {
    const { findPrMentionsInSlackChannel, clearSlackChannelIdCache } = await import(
      "@/modules/slack/lib/slack-channel-history"
    );
    clearSlackChannelIdCache();

    fetchMock.mockImplementation(async (url: string) => {
      const href = String(url);
      if (href.includes("conversations.history")) {
        return jsonOk({
          ok: true,
          has_more: false,
          messages: [
            { ts: "200.0", user: "U1", text: `older share ${PR_URL}`, reply_count: 1 },
            { ts: "300.0", user: "U2", text: `newer top ${PR_URL}`, reply_count: 0 }
          ]
        });
      }
      if (href.includes("conversations.replies")) {
        return jsonOk({
          ok: true,
          has_more: false,
          messages: [
            { ts: "200.0", user: "U1", text: `older share ${PR_URL}` },
            { ts: "250.0", user: "U3", text: `mid reply ${PR_URL}`, thread_ts: "200.0" }
          ]
        });
      }
      if (href.includes("chat.getPermalink")) {
        return jsonOk({ ok: true, permalink: "https://slack.example/p" });
      }
      return jsonOk({ ok: false, error: "unexpected" });
    });

    const result = await findPrMentionsInSlackChannel({
      channel: CHANNEL,
      urls: [PR_URL],
      lookbackDays: 30,
      now: NOW
    });

    const mentions = result.mentionsByUrl.get(PR_URL) ?? [];
    expect(mentions.map((m) => m.ts)).toEqual(["300.0", "250.0", "200.0"]);
    expect(mentions[1]).toMatchObject({ ts: "250.0", threadTs: "200.0" });
  });
});
