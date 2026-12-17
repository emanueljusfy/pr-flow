import { describe, expect, it, vi } from "vitest";
import {
  PR_DECISIONS_CHAT_DIFF_MAX,
  truncateDecisionChatText
} from "@/modules/pr-decisions/lib/pr-decisions-chat-context";
import { buildDecisionChatPrompt } from "@/modules/pr-decisions/lib/pr-decisions-chat-prompt";
import { runPrDecisionsChat } from "@/modules/pr-decisions/lib/pr-decisions-chat-service";
import {
  prDecisionsChatAgentResultSchema,
  type PrDecisionsChatBody
} from "@/modules/pr-decisions/lib/pr-decisions-chat-validation";

const baseBody: PrDecisionsChatBody = {
  repo: "jusfy-lawsuit-front",
  pr: 256,
  decisionId: "D1",
  item: {
    id: "D1",
    what: "renomear o emitente",
    proposal: "aceitar e renomear",
    task: null,
    manual: false,
    link: "https://github.com/jusfy/jusfy-lawsuit-front/pull/256#discussion_r1"
  },
  messages: [{ role: "user", content: "devo aceitar?" }]
};

describe("pr-decisions-chat-service", () => {
  it("uses care config agent and model", async () => {
    const runAgent = vi.fn().mockResolvedValue({
      ok: true,
      result: { reply: "Sim, faz sentido." }
    });
    await runPrDecisionsChat(baseBody, {
      getConfig: async () =>
        ({
          enabled: true,
          intervalMinutes: 30,
          agentId: "kiro",
          model: "claude-opus-5-5"
        }) as never,
      loadContext: async () => ({
        title: "t",
        body: "b",
        comments: "c",
        diff: "d"
      }),
      runAgent
    });
    expect(runAgent).toHaveBeenCalledWith(
      expect.objectContaining({ agentId: "kiro", model: "claude-opus-5-5" }),
      undefined
    );
  });

  it("builds prompt with item PR thread and diff", () => {
    const longDiff = `${"x".repeat(PR_DECISIONS_CHAT_DIFF_MAX + 50)}`;
    const truncated = truncateDecisionChatText(longDiff, PR_DECISIONS_CHAT_DIFF_MAX);
    expect(truncated.length).toBeLessThan(longDiff.length);
    expect(truncated.endsWith("…(truncado)")).toBe(true);
    expect(truncated.slice(0, PR_DECISIONS_CHAT_DIFF_MAX)).toBe(longDiff.slice(0, PR_DECISIONS_CHAT_DIFF_MAX));

    const prompt = buildDecisionChatPrompt({
      repo: baseBody.repo,
      pr: baseBody.pr,
      item: baseBody.item,
      messages: baseBody.messages,
      context: {
        title: "Fix emitente",
        body: "muda o nome",
        comments: "@rev: muda aqui",
        diff: truncated
      }
    });
    expect(prompt).toContain("renomear o emitente");
    expect(prompt).toContain("aceitar e renomear");
    expect(prompt).toContain("Fix emitente");
    expect(prompt).toContain("muda o nome");
    expect(prompt).toContain("@rev: muda aqui");
    expect(prompt).toContain("…(truncado)");
    expect(prompt).toContain("devo aceitar?");
    expect(prompt).toContain("jusfy/jusfy-lawsuit-front#256");
  });

  it("returns reply and optional suggestion actions", async () => {
    for (const action of ["accept", "reject", "done"] as const) {
      const parsed = prDecisionsChatAgentResultSchema.safeParse({
        reply: `sugere ${action}`,
        suggestion: { action }
      });
      expect(parsed.success, action).toBe(true);
      if (parsed.success) {
        expect(parsed.data.suggestion).toEqual({ action });
      }
    }
    expect(prDecisionsChatAgentResultSchema.safeParse({ reply: "x", suggestion: { action: "other" } }).success).toBe(
      false
    );

    const withSuggestion = await runPrDecisionsChat(baseBody, {
      getConfig: async () => ({ agentId: "kiro", model: "m" }) as never,
      loadContext: async () => ({ title: "", body: "", comments: "", diff: "" }),
      runAgent: async () => ({ ok: true, result: { reply: "Aceite.", suggestion: { action: "accept" } } })
    });
    expect(withSuggestion).toEqual({ reply: "Aceite.", suggestion: { action: "accept" } });

    const without = await runPrDecisionsChat(baseBody, {
      getConfig: async () => ({ agentId: "kiro", model: "m" }) as never,
      loadContext: async () => ({ title: "", body: "", comments: "", diff: "" }),
      runAgent: async () => ({ ok: true, result: { reply: "Só conversa." } })
    });
    expect(without).toEqual({ reply: "Só conversa." });
  });
});
