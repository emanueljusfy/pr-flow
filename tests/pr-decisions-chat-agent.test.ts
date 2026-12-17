import { describe, expect, it } from "vitest";
import { decisionChatAgentArgs } from "@/modules/pr-decisions/lib/pr-decisions-chat-agent";

describe("decisionChatAgentArgs", () => {
  it("chat agent args for care agents", () => {
    const prompt = "P";
    const claude = decisionChatAgentArgs("claude", "claude-sonnet-5-5", prompt);
    expect(claude).toEqual([
      "-p",
      prompt,
      "--model",
      "claude-sonnet-5-5",
      "--permission-mode",
      "dontAsk",
      "--output-format",
      "json"
    ]);

    const kiro = decisionChatAgentArgs("kiro", "claude-sonnet-5-5", prompt);
    expect(kiro).toEqual(["chat", "--model", "claude-sonnet-5.5", "--no-interactive", prompt]);

    expect(decisionChatAgentArgs("cursor-agent", "auto", prompt)).toBeNull();
    expect(decisionChatAgentArgs("unknown", "m", prompt)).toBeNull();
  });
});
