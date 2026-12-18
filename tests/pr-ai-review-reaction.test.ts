import { beforeEach, describe, expect, it, vi } from "vitest";

const getPrSlackShareThreadByUrl = vi.fn();
const findPrMentionsInSlackChannel = vi.fn();
const resolveSlackChannelId = vi.fn(async (nameOrId: string) => (nameOrId.startsWith("C") ? nameOrId : "C0PRCHAN"));
const addSlackReaction = vi.fn();
const isSlackConfigured = vi.fn(() => true);
const getSlackPrShareChannels = vi.fn(() => ["squad-jornada-pr", "C0CCCPC3ALV"]);

vi.mock("@/modules/prs/lib/pr-slack-share-repository", () => ({
  getPrSlackShareThreadByUrl: (...args: unknown[]) => getPrSlackShareThreadByUrl(...args)
}));
vi.mock("@/modules/slack/lib/slack-channel-history", () => ({
  findPrMentionsInSlackChannel: (...args: unknown[]) => findPrMentionsInSlackChannel(...args),
  resolveSlackChannelId: (nameOrId: string) => resolveSlackChannelId(nameOrId)
}));
vi.mock("@/modules/slack/lib/slack-client", () => ({
  addSlackReaction: (...args: unknown[]) => addSlackReaction(...args)
}));
vi.mock("@/modules/slack/lib/slack-config", () => ({
  isSlackConfigured: () => isSlackConfigured(),
  getSlackPrShareChannels: () => getSlackPrShareChannels()
}));
vi.mock("@/modules/observability/lib/system-logger", () => ({
  writeSystemLogFireAndForget: vi.fn()
}));

import { reactToAiReviewVerdict } from "@/modules/pr-ai-review/lib/slack-reaction";

const PR_URL = "https://github.com/jusfy/jusfy-lawsuit/pull/671";

function mention(ts: string, threadTs = ts) {
  return { ts, threadTs, postedAt: "", user: "U1", botId: null, replyCount: 0, text: PR_URL, permalink: null };
}

beforeEach(() => {
  vi.clearAllMocks();
  isSlackConfigured.mockReturnValue(true);
  getSlackPrShareChannels.mockReturnValue(["squad-jornada-pr", "C0CCCPC3ALV"]);
  addSlackReaction.mockResolvedValue(true);
  getPrSlackShareThreadByUrl.mockResolvedValue({ channel: "C0SHARED", threadTs: "111.000" });
});

describe("reactToAiReviewVerdict", () => {
  it("reacts on thread reply", async () => {
    getPrSlackShareThreadByUrl.mockResolvedValue(null);
    findPrMentionsInSlackChannel.mockImplementation(async ({ channel }: { channel: string }) => ({
      channelId: channel === "C0CCCPC3ALV" ? "C0CCCPC3ALV" : "C0PRCHAN",
      mentionsByUrl:
        channel === "C0CCCPC3ALV"
          ? new Map([[PR_URL, [mention("1797594617.062639", "1797594611.720589")]]])
          : new Map([[PR_URL, []]])
    }));

    await expect(reactToAiReviewVerdict({ prUrl: PR_URL, verdict: "APPROVE" })).resolves.toBe("reacted");
    expect(addSlackReaction).toHaveBeenCalledWith({
      channel: "C0CCCPC3ALV",
      timestamp: "1797594617.062639",
      name: "white_check_mark"
    });
  });

  it("reacts on newest thread reply for re-review", async () => {
    getPrSlackShareThreadByUrl.mockResolvedValue(null);
    findPrMentionsInSlackChannel.mockImplementation(async ({ channel }: { channel: string }) => ({
      channelId: channel === "C0CCCPC3ALV" ? "C0CCCPC3ALV" : "C0PRCHAN",
      mentionsByUrl:
        channel === "C0CCCPC3ALV"
          ? new Map([
              [
                PR_URL,
                [
                  mention("1797599999.000002", "1797594611.720589"),
                  mention("1797594617.062639", "1797594611.720589")
                ]
              ]
            ])
          : new Map([[PR_URL, []]])
    }));

    await expect(reactToAiReviewVerdict({ prUrl: PR_URL, verdict: "APPROVE" })).resolves.toBe("reacted");
    expect(addSlackReaction).toHaveBeenCalledWith({
      channel: "C0CCCPC3ALV",
      timestamp: "1797599999.000002",
      name: "white_check_mark"
    });

    // Cross-channel: newest mention across both channels wins even when it is in the first scanned channel.
    findPrMentionsInSlackChannel.mockImplementation(async ({ channel }: { channel: string }) => ({
      channelId: channel === "C0CCCPC3ALV" ? "C0CCCPC3ALV" : "C0PRCHAN",
      mentionsByUrl:
        channel === "C0CCCPC3ALV"
          ? new Map([[PR_URL, [mention("1797594617.062639", "1797594611.720589")]]])
          : new Map([[PR_URL, [mention("1797600000.000001", "1797594611.720589")]]])
    }));
    await expect(reactToAiReviewVerdict({ prUrl: PR_URL, verdict: "APPROVE" })).resolves.toBe("reacted");
    expect(addSlackReaction).toHaveBeenLastCalledWith({
      channel: "C0PRCHAN",
      timestamp: "1797600000.000001",
      name: "white_check_mark"
    });
  });

  it("scans all PR share channels", async () => {
    getPrSlackShareThreadByUrl.mockResolvedValue(null);

    // 1. Found in second channel when first has no match.
    findPrMentionsInSlackChannel.mockImplementation(async ({ channel }: { channel: string }) => ({
      channelId: channel === "C0CCCPC3ALV" ? "C0CCCPC3ALV" : "C0PRCHAN",
      mentionsByUrl:
        channel === "C0CCCPC3ALV" ? new Map([[PR_URL, [mention("250.000", "200.000")]]]) : new Map([[PR_URL, []]])
    }));
    await expect(reactToAiReviewVerdict({ prUrl: PR_URL, verdict: "APPROVE" })).resolves.toBe("reacted");
    expect(findPrMentionsInSlackChannel).toHaveBeenCalledWith({
      channel: "squad-jornada-pr",
      urls: [PR_URL],
      lookbackDays: 30
    });
    expect(findPrMentionsInSlackChannel).toHaveBeenCalledWith({
      channel: "C0CCCPC3ALV",
      urls: [PR_URL],
      lookbackDays: 30
    });

    // 2. Found in second channel even when first channel scan fails.
    findPrMentionsInSlackChannel.mockImplementation(async ({ channel }: { channel: string }) => {
      if (channel === "squad-jornada-pr") {
        throw new Error("not_in_channel");
      }
      return {
        channelId: "C0CCCPC3ALV",
        mentionsByUrl: new Map([[PR_URL, [mention("260.000", "200.000")]]])
      };
    });
    await expect(reactToAiReviewVerdict({ prUrl: PR_URL, verdict: "APPROVE" })).resolves.toBe("reacted");
    expect(addSlackReaction).toHaveBeenLastCalledWith({
      channel: "C0CCCPC3ALV",
      timestamp: "260.000",
      name: "white_check_mark"
    });

    // 3. Not found when all channels succeed with no mentions.
    addSlackReaction.mockClear();
    findPrMentionsInSlackChannel.mockResolvedValue({
      channelId: "C0PRCHAN",
      mentionsByUrl: new Map([[PR_URL, []]])
    });
    await expect(reactToAiReviewVerdict({ prUrl: PR_URL, verdict: "APPROVE" })).resolves.toBe("not_found");
    expect(addSlackReaction).not.toHaveBeenCalled();

    // 4. Error when no channel finds a mention and at least one scan fails.
    findPrMentionsInSlackChannel.mockImplementation(async ({ channel }: { channel: string }) => {
      if (channel === "squad-jornada-pr") {
        throw new Error("missing_scope");
      }
      return { channelId: "C0CCCPC3ALV", mentionsByUrl: new Map([[PR_URL, []]]) };
    });
    await expect(reactToAiReviewVerdict({ prUrl: PR_URL, verdict: "COMMENT" })).resolves.toBe("error");
  });

  it("maps verdict to reaction emoji", async () => {
    await expect(reactToAiReviewVerdict({ prUrl: PR_URL, verdict: "APPROVE" })).resolves.toBe("reacted");
    await expect(reactToAiReviewVerdict({ prUrl: PR_URL, verdict: "COMMENT" })).resolves.toBe("reacted");
    await expect(reactToAiReviewVerdict({ prUrl: PR_URL, verdict: "REQUEST_CHANGES" })).resolves.toBe("reacted");
    expect(addSlackReaction.mock.calls.map(([input]) => input.name)).toEqual([
      "white_check_mark",
      "speech_balloon",
      "speech_balloon"
    ]);
  });

  it("uses recorded share without scanning", async () => {
    await expect(reactToAiReviewVerdict({ prUrl: PR_URL, verdict: "APPROVE" })).resolves.toBe("reacted");
    expect(findPrMentionsInSlackChannel).not.toHaveBeenCalled();
    expect(addSlackReaction).toHaveBeenCalledWith({
      channel: "C0SHARED",
      timestamp: "111.000",
      name: "white_check_mark"
    });
  });

  it("handles skipped already_reacted and reaction error", async () => {
    isSlackConfigured.mockReturnValue(false);
    await expect(reactToAiReviewVerdict({ prUrl: PR_URL, verdict: "APPROVE" })).resolves.toBe("skipped");
    expect(addSlackReaction).not.toHaveBeenCalled();

    isSlackConfigured.mockReturnValue(true);
    addSlackReaction.mockResolvedValue(false);
    await expect(reactToAiReviewVerdict({ prUrl: PR_URL, verdict: "APPROVE" })).resolves.toBe("already_reacted");

    addSlackReaction.mockRejectedValue(new Error("Slack: ratelimited"));
    await expect(reactToAiReviewVerdict({ prUrl: PR_URL, verdict: "APPROVE" })).resolves.toBe("error");
  });
});
