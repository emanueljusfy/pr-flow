import { describe, expect, it, vi } from "vitest";
import { buildDecisionChatPrompt } from "@/modules/pr-decisions/lib/pr-decisions-chat-prompt";
import { runPrDecisionsChat } from "@/modules/pr-decisions/lib/pr-decisions-chat-service";
import type { PrDecisionsChatBody } from "@/modules/pr-decisions/lib/pr-decisions-chat-validation";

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
    const prompt = buildDecisionChatPrompt({
      repo: baseBody.repo,
      pr: baseBody.pr,
      item: baseBody.item,
      messages: baseBody.messages,
      context: {
        title: "Fix emitente",
        body: "muda o nome",
        comments: "@rev: muda aqui",
        diff: "diff --git a/x.ts"
      }
    });
    expect(prompt).toContain("renomear o emitente");
    expect(prompt).toContain("aceitar e renomear");
    expect(prompt).toContain("Fix emitente");
    expect(prompt).toContain("muda o nome");
    expect(prompt).toContain("@rev: muda aqui");
    expect(prompt).toContain("diff --git a/x.ts");
    expect(prompt).toContain("devo aceitar?");
    expect(prompt).toContain("jusfy/jusfy-lawsuit-front#256");
  });

  it("returns reply and optional suggestion actions", async () => {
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
