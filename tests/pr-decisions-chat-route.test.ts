import { beforeEach, describe, expect, it, vi } from "vitest";
import { PrDecisionsChatError } from "@/modules/pr-decisions/lib/pr-decisions-chat-service";

const runPrDecisionsChat = vi.fn();

vi.mock("@/modules/pr-decisions/lib/pr-decisions-chat-service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/modules/pr-decisions/lib/pr-decisions-chat-service")>()),
  runPrDecisionsChat: (...args: unknown[]) => runPrDecisionsChat(...args)
}));
vi.mock("@/modules/observability/lib/system-logger", () => ({ writeSystemLogFireAndForget: vi.fn() }));

const validBody = {
  repo: "jusfy-lawsuit-front",
  pr: 256,
  decisionId: "D1",
  item: {
    id: "D1",
    what: "x",
    proposal: "y",
    task: null,
    manual: false,
    link: null
  },
  messages: [{ role: "user", content: "oi" }]
};

function request(body: unknown, headers: Record<string, string> = {}) {
  return new Request("http://localhost:3847/api/prs/decisions/chat", {
    method: "POST",
    headers: { "content-type": "application/json", host: "localhost:3847", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body)
  });
}

describe("POST /api/prs/decisions/chat", () => {
  beforeEach(() => {
    runPrDecisionsChat.mockReset();
    runPrDecisionsChat.mockResolvedValue({ reply: "olá" });
  });

  it("returns 400 for invalid body", async () => {
    const { POST } = await import("@/app/api/prs/decisions/chat/route");
    const response = await POST(request({ ...validBody, messages: [] }));
    expect(response.status).toBe(400);
    expect((await response.json()).error).toEqual(expect.any(String));
    expect(runPrDecisionsChat).not.toHaveBeenCalled();
  });

  it("same-origin guard", async () => {
    const { POST } = await import("@/app/api/prs/decisions/chat/route");
    const cases: Array<{ label: string; req: Request; status: number; calls: boolean }> = [
      {
        label: "other Origin",
        req: request(validBody, { origin: "https://evil.example" }),
        status: 403,
        calls: false
      },
      {
        label: "matching Origin",
        req: request(validBody, { origin: "http://localhost:3847" }),
        status: 200,
        calls: true
      },
      {
        label: "no Origin",
        req: request(validBody),
        status: 200,
        calls: true
      }
    ];
    for (const testCase of cases) {
      runPrDecisionsChat.mockClear();
      runPrDecisionsChat.mockResolvedValue({ reply: "olá" });
      const response = await POST(testCase.req);
      expect(response.status, testCase.label).toBe(testCase.status);
      expect(runPrDecisionsChat.mock.calls.length > 0, testCase.label).toBe(testCase.calls);
    }
  });

  it("returns 503 when agent unavailable", async () => {
    const { POST } = await import("@/app/api/prs/decisions/chat/route");
    const cases: Array<{ code: "agent_unsupported" | "agent_missing"; message: string }> = [
      { code: "agent_unsupported", message: "agente cursor-agent não é suportado pelo chat" },
      { code: "agent_missing", message: "agente kiro não encontrado no PATH" }
    ];
    for (const testCase of cases) {
      runPrDecisionsChat.mockRejectedValueOnce(new PrDecisionsChatError(testCase.message, testCase.code));
      const response = await POST(request(validBody));
      expect(response.status, testCase.code).toBe(503);
      expect(await response.json(), testCase.code).toEqual({
        error: testCase.message,
        code: testCase.code
      });
    }
  });
});
