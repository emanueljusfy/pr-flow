import {
  getPrDatasetVersions,
  subscribePrDatasetChanges,
  trackPrDatasetStream
} from "@/modules/prs/lib/pr-dataset-events";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const HEARTBEAT_MS = 25_000;

/**
 * SSE: `ready` on connect with the last known change of each dataset, then `dataset`
 * (`{ dataset, version }`, no payload) whenever the monitor or the reviewer queue changes.
 * The client answers with its usual conditional GET.
 */
export function GET(request: Request): Response {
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

      const unsubscribe = subscribePrDatasetChanges((change) => send("dataset", change));
      const heartbeat = setInterval(() => write(": ping\n\n"), HEARTBEAT_MS);
      // An idle stream must not hold the process open on shutdown.
      heartbeat.unref?.();
      const close = () => {
        cleanup();
        try {
          controller.close();
        } catch {
          // already closed
        }
      };
      // Also closed on SIGTERM/SIGINT, so an open page never delays the shutdown.
      const untrack = trackPrDatasetStream(close);
      cleanup = () => {
        clearInterval(heartbeat);
        unsubscribe();
        untrack();
        request.signal.removeEventListener("abort", close);
      };
      request.signal.addEventListener("abort", close);
      send("ready", { versions: getPrDatasetVersions() });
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
