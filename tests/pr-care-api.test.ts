import { afterEach, describe, expect, it, vi } from "vitest";
import { getCareConfig } from "@/modules/pr-care/lib/repository";
import { withAiReviewTestDb } from "./pr-ai-review-test-db";

const startCareRound = vi.fn();
vi.mock("@/modules/pr-care/lib/round-service", () => ({ startCareRound: (...args: unknown[]) => startCareRound(...args) }));
vi.mock("@/modules/pr-ai-review/lib/agent-registry", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/modules/pr-ai-review/lib/agent-registry")>()),
  listCachedAiReviewAgents: async () => [
    { id: "claude", label: "Claude Code", binary: "claude", installed: true },
    { id: "cursor-agent", label: "Cursor Agent", binary: "agent", installed: true },
    { id: "kiro", label: "Kiro", binary: "kiro-cli", installed: false }
  ]
}));
vi.mock("@/modules/observability/lib/system-logger", () => ({ writeSystemLogFireAndForget: vi.fn() }));

const put = (body: unknown) =>
  new Request("http://localhost/api/prs/care/config", { method: "PUT", body: typeof body === "string" ? body : JSON.stringify(body) });

describe("PR care API", () => {
  afterEach(() => startCareRound.mockReset());

  it("starts off, lists only supported agents and schedules the first round when turned on", async () => {
    await withAiReviewTestDb(async () => {
      const { GET, PUT } = await import("@/app/api/prs/care/config/route");
      const initial = await (await GET()).json();
      expect(initial.config).toMatchObject({ enabled: false, intervalMinutes: 5, agentId: "kiro", model: "claude-sonnet-5-5", legacyImported: false });
      expect(initial.agents.map((agent: { id: string }) => agent.id)).toEqual(["claude", "kiro"]);

      const before = Date.now();
      const response = await PUT(put({ enabled: true, intervalMinutes: 15, agentId: "claude", model: "claude-opus-5-5" }));
      expect(response.status).toBe(200);
      const config = await getCareConfig();
      expect(config).toMatchObject({ enabled: true, intervalMinutes: 15, agentId: "claude", model: "claude-opus-5-5" });
      expect(new Date(config.nextRunAt).getTime()).toBeGreaterThanOrEqual(before);
    });
  });

  it("rejects an invalid config without changing it", async () => {
    await withAiReviewTestDb(async () => {
      const { PUT } = await import("@/app/api/prs/care/config/route");
      const cases: Array<[string, unknown, RegExp]> = [
        ["interval", { intervalMinutes: 7 }, /intervalo/],
        ["agent", { agentId: "cursor-agent" }, /Agente não suportado/],
        ["model", { model: "x; rm -rf" }, /Modelo/],
        ["extra", { nextRunAt: "2020" }, /inválido/],
        ["not json", "{", /inválido/]
      ];
      for (const [label, body, message] of cases) {
        const response = await PUT(put(body));
        expect(response.status, label).toBe(400);
        expect((await response.json()).error, label).toMatch(message);
      }
      expect(await getCareConfig()).toMatchObject({ enabled: false, intervalMinutes: 5, agentId: "kiro" });
    });
  });

  it("starts a manual round in the background and refuses a second one", async () => {
    const { POST } = await import("@/app/api/prs/care/run/route");
    startCareRound.mockResolvedValueOnce({ status: "started", roundId: "r1", done: new Promise(() => undefined) });
    const started = await POST();
    expect([started.status, await started.json()]).toEqual([202, { roundId: "r1" }]);
    expect(startCareRound).toHaveBeenCalledWith("manual");

    startCareRound.mockResolvedValueOnce({ status: "busy" });
    expect((await POST()).status).toBe(409);
    startCareRound.mockRejectedValueOnce(new Error("db"));
    expect((await POST()).status).toBe(500);
  });
});
