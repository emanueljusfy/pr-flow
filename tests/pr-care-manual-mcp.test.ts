import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { describe, expect, it, vi } from "vitest";

const submitCareFeedback = vi.fn();

vi.mock("@/modules/pr-care/lib/manual-feedback", () => ({
  submitCareFeedback: (...args: unknown[]) => submitCareFeedback(...args)
}));

type Handler = (args: { repo: string; pr: number; id: string; text: string }) => Promise<{
  isError?: boolean;
  content: { type: string; text: string }[];
}>;

async function registeredHandler(): Promise<Handler> {
  const { registerPrCareTools } = await import("@/modules/mcp/lib/tools/pr-care-tools");
  const handlers = new Map<string, Handler>();
  const server = {
    registerTool: (name: string, _config: unknown, handler: Handler) => handlers.set(name, handler)
  } as unknown as McpServer;
  registerPrCareTools(server);
  const handler = handlers.get("submit_pr_care_feedback");
  if (!handler) {
    throw new Error("submit_pr_care_feedback is not registered");
  }
  return handler;
}

const input = { repo: "jusfy-lawsuit-front", pr: 256, id: "D1", text: "ANALYZE ok" };

describe("submit_pr_care_feedback MCP tool", () => {
  it("submit_pr_care_feedback stores the feedback and errors like the route", async () => {
    const handler = await registeredHandler();

    submitCareFeedback.mockResolvedValueOnce({ ok: true, status: "received", applying: true });
    const ok = await handler(input);
    expect(ok.isError).toBeUndefined();
    expect(JSON.parse(ok.content[0]!.text)).toEqual({ status: "received", applying: true });
    expect(submitCareFeedback).toHaveBeenLastCalledWith({ ...input, source: "agent" });

    for (const code of ["invalid", "unknown_item", "closed"] as const) {
      submitCareFeedback.mockResolvedValueOnce({ ok: false, code, error: `erro ${code}` });
      const failed = await handler(input);
      expect(failed.isError).toBe(true);
      expect(JSON.parse(failed.content[0]!.text)).toMatchObject({ error: `erro ${code}`, code });
    }
  });
});
