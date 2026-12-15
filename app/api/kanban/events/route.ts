import { kanbanErrorResponse } from "@/modules/kanban/lib/kanban-http";
import { subscribeKanban } from "@/modules/kanban/lib/kanban-service";
import { kanbanClientIdQuerySchema } from "@/modules/kanban/lib/validation";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const HEARTBEAT_MS = 25_000;

/** SSE: `ready` on connect, then `board` for every change not made by `clientId`. */
export function GET(request: Request): Response {
  const parsed = kanbanClientIdQuerySchema.safeParse(new URL(request.url).searchParams.get("clientId"));
  if (!parsed.success) {
    return kanbanErrorResponse(400, "invalid_body", "clientId is required");
  }
  const encoder = new TextEncoder();
  let cleanup = () => {};

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const write = (chunk: string) => {
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          cleanup();
        }
      };
      const send = (event: string, data: unknown) => write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

      const unsubscribe = subscribeKanban(parsed.data, ({ type, source }) => send("board", { type, source }));
      const heartbeat = setInterval(() => write(": ping\n\n"), HEARTBEAT_MS);
      const onAbort = () => {
        cleanup();
        try {
          controller.close();
        } catch {
          // already closed
        }
      };
      cleanup = () => {
        clearInterval(heartbeat);
        unsubscribe();
        request.signal.removeEventListener("abort", onAbort);
      };
      request.signal.addEventListener("abort", onAbort);
      send("ready", {});
    },
    cancel() {
      cleanup();
    }
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive"
    }
  });
}
