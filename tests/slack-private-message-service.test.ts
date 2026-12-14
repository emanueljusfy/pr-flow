import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SlackConfigError } from "@/modules/slack/lib/slack-config";
import { withAiReviewTestDb } from "./pr-ai-review-test-db";

const openSlackDm = vi.fn();
const postSlackMessage = vi.fn();
const getSlackPermalink = vi.fn();
const getGithubLogin = vi.fn();
const resolveGithubLoginToSlackUserId = vi.fn();

vi.mock("@/modules/slack/lib/slack-client", () => ({
  SlackApiError: class SlackApiError extends Error {
    constructor(
      message: string,
      readonly slackError?: string
    ) {
      super(message);
      this.name = "SlackApiError";
    }
  },
  openSlackDm: (...args: unknown[]) => openSlackDm(...args),
  postSlackMessage: (...args: unknown[]) => postSlackMessage(...args),
  getSlackPermalink: (...args: unknown[]) => getSlackPermalink(...args)
}));

vi.mock("@/modules/app/lib/github-login-repository", () => ({
  getGithubLogin: () => getGithubLogin()
}));

vi.mock("@/modules/slack/lib/slack-github-user-resolve", () => ({
  resolveGithubLoginToSlackUserId: (...args: unknown[]) => resolveGithubLoginToSlackUserId(...args)
}));

describe("sendPrivateSlackMessage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.SLACK_OWNER_USER_ID;
    openSlackDm.mockResolvedValue("D123");
    postSlackMessage.mockResolvedValue({ ok: true, channel: "D123", ts: "111.1" });
    getSlackPermalink.mockResolvedValue("https://slack.com/archives/D123/p1111");
  });

  afterEach(() => {
    delete process.env.SLACK_OWNER_USER_ID;
  });

  it("sends DM to owner with unfurls off", () =>
    withAiReviewTestDb(async () => {
      const { sendPrivateSlackMessage } = await import("@/modules/slack/lib/slack-private-message-service");

      const cases: Array<{ label: string; setup: () => void; expectedUser: string }> = [
        {
          label: "env",
          setup: () => {
            process.env.SLACK_OWNER_USER_ID = "U093ERW57E0";
          },
          expectedUser: "U093ERW57E0"
        },
        {
          label: "github resolve",
          setup: () => {
            delete process.env.SLACK_OWNER_USER_ID;
            getGithubLogin.mockResolvedValue("emanueljusfy");
            resolveGithubLoginToSlackUserId.mockResolvedValue("U1");
          },
          expectedUser: "U1"
        }
      ];

      for (const testCase of cases) {
        vi.clearAllMocks();
        openSlackDm.mockResolvedValue("D123");
        postSlackMessage.mockResolvedValue({ ok: true, channel: "D123", ts: "111.1" });
        getSlackPermalink.mockResolvedValue("https://slack.com/archives/D123/p1111");
        testCase.setup();

        const result = await sendPrivateSlackMessage({ text: `hello ${testCase.label}` });

        expect(openSlackDm, testCase.label).toHaveBeenCalledWith(testCase.expectedUser);
        expect(postSlackMessage, testCase.label).toHaveBeenCalledWith({
          channel: "D123",
          text: `hello ${testCase.label}`,
          threadTs: undefined,
          unfurlLinks: false,
          unfurlMedia: false
        });
        expect(result, testCase.label).toEqual({
          ok: true,
          skipped: false,
          channel: "D123",
          ts: "111.1",
          permalink: "https://slack.com/archives/D123/p1111"
        });
      }
    }));

  it("passes threadTs to postSlackMessage", () =>
    withAiReviewTestDb(async () => {
      process.env.SLACK_OWNER_USER_ID = "U093ERW57E0";
      const { sendPrivateSlackMessage } = await import("@/modules/slack/lib/slack-private-message-service");

      await sendPrivateSlackMessage({ text: "reply", threadTs: "100.2" });

      expect(postSlackMessage).toHaveBeenCalledWith(
        expect.objectContaining({ text: "reply", threadTs: "100.2", unfurlLinks: false, unfurlMedia: false })
      );
    }));

  it("passes markdown to postSlackMessage", () =>
    withAiReviewTestDb(async () => {
      process.env.SLACK_OWNER_USER_ID = "U093ERW57E0";
      const { sendPrivateSlackMessage } = await import("@/modules/slack/lib/slack-private-message-service");

      await sendPrivateSlackMessage({ text: "| a |", markdown: true });

      expect(postSlackMessage).toHaveBeenCalledWith(
        expect.objectContaining({ text: "| a |", markdown: true, unfurlLinks: false, unfurlMedia: false })
      );
    }));

  it("passes buttons to postSlackMessage", () =>
    withAiReviewTestDb(async () => {
      process.env.SLACK_OWNER_USER_ID = "U093ERW57E0";
      const { sendPrivateSlackMessage } = await import("@/modules/slack/lib/slack-private-message-service");
      const buttons = [{ text: "Decidir", url: "http://localhost:3847/prs/decisoes?repo=r&pr=1&ids=D1" }];

      await sendPrivateSlackMessage({ text: "decisões", buttons });

      expect(postSlackMessage).toHaveBeenCalledWith(expect.objectContaining({ text: "decisões", buttons }));
    }));

  it("skips Slack when dedupeKey already stored", () =>
    withAiReviewTestDb(async () => {
      process.env.SLACK_OWNER_USER_ID = "U093ERW57E0";
      const { sendPrivateSlackMessage } = await import("@/modules/slack/lib/slack-private-message-service");

      const first = await sendPrivateSlackMessage({
        text: "decisions",
        dedupeKey: "cuidar-prs:decisoes:2026-12-04"
      });
      expect(first.skipped).toBe(false);
      expect(openSlackDm).toHaveBeenCalledTimes(1);

      openSlackDm.mockClear();
      postSlackMessage.mockClear();
      getSlackPermalink.mockClear();

      const skipped = await sendPrivateSlackMessage({
        text: "decisions again",
        dedupeKey: "cuidar-prs:decisoes:2026-12-04"
      });
      expect(skipped).toEqual({
        ok: true,
        skipped: true,
        channel: first.channel,
        ts: first.ts,
        permalink: first.permalink
      });
      expect(openSlackDm).not.toHaveBeenCalled();
      expect(postSlackMessage).not.toHaveBeenCalled();

      postSlackMessage.mockResolvedValue({ ok: true, channel: "D123", ts: "222.2" });
      getSlackPermalink.mockResolvedValue("https://slack.com/archives/D123/p2222");
      openSlackDm.mockResolvedValue("D123");

      const otherKey = await sendPrivateSlackMessage({
        text: "other day",
        dedupeKey: "cuidar-prs:decisoes:2026-12-05"
      });
      expect(otherKey.skipped).toBe(false);
      expect(openSlackDm).toHaveBeenCalledTimes(1);
      expect(otherKey.ts).toBe("222.2");
    }));

  it("posts every time when dedupeKey omitted", () =>
    withAiReviewTestDb(async () => {
      process.env.SLACK_OWNER_USER_ID = "U093ERW57E0";
      const { sendPrivateSlackMessage } = await import("@/modules/slack/lib/slack-private-message-service");

      await sendPrivateSlackMessage({ text: "one" });
      await sendPrivateSlackMessage({ text: "two" });

      expect(openSlackDm).toHaveBeenCalledTimes(2);
      expect(postSlackMessage).toHaveBeenCalledTimes(2);
    }));

  it("throws SlackConfigError when owner unresolved", () =>
    withAiReviewTestDb(async () => {
      delete process.env.SLACK_OWNER_USER_ID;
      getGithubLogin.mockResolvedValue(null);
      const { sendPrivateSlackMessage } = await import("@/modules/slack/lib/slack-private-message-service");

      await expect(sendPrivateSlackMessage({ text: "hi" })).rejects.toBeInstanceOf(SlackConfigError);
      expect(openSlackDm).not.toHaveBeenCalled();

      getGithubLogin.mockResolvedValue("emanueljusfy");
      resolveGithubLoginToSlackUserId.mockResolvedValue(null);
      await expect(sendPrivateSlackMessage({ text: "hi" })).rejects.toBeInstanceOf(SlackConfigError);
      expect(openSlackDm).not.toHaveBeenCalled();
    }));
});
