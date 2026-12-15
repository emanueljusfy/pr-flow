import { afterEach, describe, expect, it } from "vitest";
import {
  SlackConfigError,
  getSlackPrShareChannels,
  resolveSlackPrShareChannel
} from "@/modules/slack/lib/slack-config";

describe("resolveSlackPrShareChannel", () => {
  afterEach(() => {
    delete process.env.SLACK_PR_CHANNEL;
    delete process.env.SLACK_THREAD_TOOL_CHANNELS;
  });

  it("keeps SLACK_PR_CHANNEL when no channel is asked for", () => {
    process.env.SLACK_PR_CHANNEL = "squad-justracker-pr";
    expect(resolveSlackPrShareChannel()).toBe("squad-justracker-pr");
    expect(resolveSlackPrShareChannel("  ")).toBe("squad-justracker-pr");
  });

  it("accepts #squad-gdc-pr from the thread tools allowlist", () => {
    process.env.SLACK_PR_CHANNEL = "squad-justracker-pr";
    expect(getSlackPrShareChannels()).toEqual(["squad-justracker-pr", "C0CCCPC3ALV"]);
    expect(resolveSlackPrShareChannel("C0CCCPC3ALV")).toBe("C0CCCPC3ALV");
  });

  it("refuses a channel outside SLACK_PR_CHANNEL and SLACK_THREAD_TOOL_CHANNELS", () => {
    process.env.SLACK_PR_CHANNEL = "squad-justracker-pr";
    process.env.SLACK_THREAD_TOOL_CHANNELS = "C0CCCPC3ALV,C0OUTRO1";
    expect(resolveSlackPrShareChannel("C0OUTRO1")).toBe("C0OUTRO1");
    expect(() => resolveSlackPrShareChannel("C0OUTRO2")).toThrow(SlackConfigError);
  });
});
