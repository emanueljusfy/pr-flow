import { afterEach, describe, expect, it, vi } from "vitest";
import { emptyCareLiveGraph, setCareLivePhase } from "@/modules/pr-care/lib/live-graph";
import { publishCareLiveGraph, resetCareLiveHubForTests } from "@/modules/pr-care/lib/live-hub";
import { insertCareRound } from "@/modules/pr-care/lib/repository";
import { withAiReviewTestDb } from "./pr-ai-review-test-db";

vi.mock("@/modules/observability/lib/system-logger", () => ({ writeSystemLogFireAndForget: vi.fn() }));

async function nextSseEvent(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  decoder: TextDecoder,
  buffer: { value: string },
  timeoutMs = 2_000
): Promise<{ event: string; data: unknown }> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const chunks = buffer.value.split("\n\n");
    buffer.value = chunks.pop() ?? "";
    for (const chunk of chunks) {
      if (chunk.startsWith(":")) {
        continue;
      }
      const event = /(?:^|\n)event: (.+)/.exec(chunk)?.[1]?.trim();
      const dataLine = /(?:^|\n)data: (.+)/.exec(chunk)?.[1];
      if (event && dataLine) {
        return { event, data: JSON.parse(dataLine) };
      }
    }
    const { value, done } = await reader.read();
    if (done) {
      break;
    }
    buffer.value += decoder.decode(value, { stream: true });
  }
  throw new Error("SSE event timed out");
}

describe("PR care live API SSE", () => {
  afterEach(() => resetCareLiveHubForTests());

  it("emits ready with snapshot and graph on publish", async () => {
    await withAiReviewTestDb(async () => {
      const roundId = await insertCareRound("manual", new Date());
      await publishCareLiveGraph({
        roundId,
        status: "running",
        graph: setCareLivePhase(emptyCareLiveGraph("collect"), "collect")
      });

      const { GET: getLive } = await import("@/app/api/prs/care/live/route");
      const live = await (await getLive()).json();
      expect(live).toMatchObject({
        roundId,
        status: "running",
        graph: { orchestrator: { phase: "collect" } }
      });

      const { GET: getEvents } = await import("@/app/api/prs/care/events/route");
      const controller = new AbortController();
      const response = getEvents(new Request("http://localhost/api/prs/care/events", { signal: controller.signal }));
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toContain("text/event-stream");

      const reader = response.body!.getReader();
      const decoder = new TextDecoder();
      const buffer = { value: "" };

      const ready = await nextSseEvent(reader, decoder, buffer);
      expect(ready.event).toBe("ready");
      expect(ready.data).toMatchObject({
        roundId,
        status: "running",
        graph: { orchestrator: { phase: "collect" } }
      });

      await publishCareLiveGraph({
        roundId,
        status: "running",
        graph: setCareLivePhase(emptyCareLiveGraph("agents"), "agents")
      });
      const graphEvent = await nextSseEvent(reader, decoder, buffer);
      expect(graphEvent.event).toBe("graph");
      expect(graphEvent.data).toMatchObject({
        roundId,
        graph: { orchestrator: { phase: "agents" } }
      });

      controller.abort();
      await reader.cancel().catch(() => undefined);
    });
  });

  it("shares the snapshot and subscribers across separate module instances (cron vs route bundle)", async () => {
    await withAiReviewTestDb(async () => {
      const roundId = await insertCareRound("cron", new Date());
      vi.resetModules();
      const cronHub = await import("@/modules/pr-care/lib/live-hub");
      vi.resetModules();
      const routeHub = await import("@/modules/pr-care/lib/live-hub");
      expect(cronHub).not.toBe(routeHub);

      const received: string[] = [];
      const unsubscribe = routeHub.subscribeCareLive((snapshot) => received.push(snapshot.graph?.orchestrator.phase ?? ""));
      await cronHub.publishCareLiveGraph({
        roundId,
        status: "running",
        graph: setCareLivePhase(emptyCareLiveGraph("agents"), "agents")
      });
      unsubscribe();

      expect(received).toEqual(["agents"]);
      expect(routeHub.getCareLiveMemory()).toMatchObject({ roundId, status: "running" });
    });
  });
});
