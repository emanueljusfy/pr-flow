import { afterEach, describe, expect, it, vi } from "vitest";
import { getCareConfig, insertCareRound, updateCareRound } from "@/modules/pr-care/lib/repository";
import { CARE_ROUNDS_PAGE_SIZE } from "@/modules/pr-care/lib/domain";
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
      expect(initial.config).toMatchObject({
        enabled: false,
        intervalMinutes: 5,
        agentConcurrency: 5,
        agentId: "kiro",
        model: "claude-sonnet-5-5",
        legacyImported: false
      });
      expect(initial.agents.map((agent: { id: string }) => agent.id)).toEqual(["claude", "kiro"]);

      const before = Date.now();
      const response = await PUT(
        put({ enabled: true, intervalMinutes: 15, agentConcurrency: 3, agentId: "claude", model: "claude-opus-5-5" })
      );
      expect(response.status).toBe(200);
      const config = await getCareConfig();
      expect(config).toMatchObject({
        enabled: true,
        intervalMinutes: 15,
        agentConcurrency: 3,
        agentId: "claude",
        model: "claude-opus-5-5"
      });
      expect(new Date(config.nextRunAt).getTime()).toBeGreaterThanOrEqual(before);
    });
  });

  it("rejects an invalid config without changing it", async () => {
    await withAiReviewTestDb(async () => {
      const { PUT } = await import("@/app/api/prs/care/config/route");
      const cases: Array<[string, unknown, RegExp]> = [
        ["interval", { intervalMinutes: 7 }, /intervalo/],
        ["concurrency", { agentConcurrency: 7 }, /subagentes/],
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

  it("lists rounds paginated with page size 10", async () => {
    await withAiReviewTestDb(async () => {
      const base = Date.UTC(2026, 11, 15, 10, 0, 0);
      for (let index = 0; index < 12; index += 1) {
        const id = await insertCareRound("cron", new Date(base + index * 60_000));
        await updateCareRound(id, {
          status: "succeeded",
          summary: `s${index}`,
          finishedAt: new Date(base + index * 60_000 + 1_000)
        });
      }

      const { GET } = await import("@/app/api/prs/care/rounds/route");
      const first = await GET(new Request("http://localhost/api/prs/care/rounds"));
      expect(first.status).toBe(200);
      const page1 = await first.json();
      expect(page1).toMatchObject({
        total: 12,
        page: 1,
        pageSize: CARE_ROUNDS_PAGE_SIZE,
        hasRunning: false
      });
      expect(page1.rounds).toHaveLength(10);
      expect(page1.rounds[0].summary).toBe("s11");

      const second = await GET(new Request("http://localhost/api/prs/care/rounds?page=2"));
      const page2 = await second.json();
      expect(page2.rounds).toHaveLength(2);
      expect(page2.rounds.map((round: { summary: string }) => round.summary)).toEqual(["s1", "s0"]);
      expect(page2.page).toBe(2);
    });
  });
});
