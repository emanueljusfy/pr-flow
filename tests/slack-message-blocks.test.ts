import { describe, expect, it } from "vitest";
import {
  buildSlackMessageBlocks,
  slackLinkButtonsSchema
} from "@/modules/slack/lib/slack-message-blocks";

describe("buildSlackMessageBlocks", () => {
  it("keeps plain text and markdown behavior when there are no buttons", () => {
    expect(buildSlackMessageBlocks({ text: "oi" })).toBeUndefined();
    expect(buildSlackMessageBlocks({ text: "oi", buttons: [] })).toBeUndefined();
    expect(buildSlackMessageBlocks({ text: "| a |", markdown: true })).toEqual([
      { type: "markdown", text: "| a |" }
    ]);
  });

  it("gives every button a unique action_id", () => {
    const buttons = Array.from({ length: 25 }, (_, index) => ({
      text: `PR ${index}`,
      url: `https://example.com/${index}`
    }));
    const blocks = buildSlackMessageBlocks({ text: "oi", buttons })!;
    const actions = blocks.at(-1) as { type: string; elements: Array<{ action_id: string; url: string }> };
    expect(actions.type).toBe("actions");
    expect(new Set(actions.elements.map((element) => element.action_id)).size).toBe(25);
    expect(actions.elements[3]!.url).toBe("https://example.com/3");
  });

  it("splits long mrkdwn text into sections of at most 3000 chars", () => {
    const text = Array.from({ length: 80 }, (_, index) => `${index} ${"x".repeat(60)}`).join("\n");
    const blocks = buildSlackMessageBlocks({ text, buttons: [{ text: "a", url: "https://a.dev" }] })!;
    const sections = blocks.filter((block) => block.type === "section") as Array<{ text: { text: string } }>;
    expect(sections.length).toBeGreaterThan(1);
    for (const section of sections) {
      expect(section.text.text.length).toBeLessThanOrEqual(3000);
    }
    expect(sections.map((section) => section.text.text).join("\n")).toBe(text);
  });
});

describe("slackLinkButtonsSchema", () => {
  it("accepts valid buttons and rejects invalid ones", () => {
    const cases: Array<{ label: string; value: unknown; ok: boolean }> = [
      { label: "http localhost", value: [{ text: "Decidir", url: "http://localhost:3847/prs/decisoes?repo=r&pr=1&ids=D1" }], ok: true },
      { label: "https", value: [{ text: "x".repeat(75), url: "https://github.com/jusfy/r/pull/1" }], ok: true },
      { label: "text too long", value: [{ text: "x".repeat(76), url: "https://a.dev" }], ok: false },
      { label: "blank text", value: [{ text: "   ", url: "https://a.dev" }], ok: false },
      { label: "ftp", value: [{ text: "x", url: "ftp://a.dev/file" }], ok: false },
      { label: "not a url", value: [{ text: "x", url: "abrir" }], ok: false },
      { label: "too many", value: Array.from({ length: 26 }, () => ({ text: "x", url: "https://a.dev" })), ok: false }
    ];
    for (const testCase of cases) {
      expect(slackLinkButtonsSchema.safeParse(testCase.value).success, testCase.label).toBe(testCase.ok);
    }
  });
});
