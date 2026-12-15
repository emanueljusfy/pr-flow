import { NextResponse } from "next/server";
import { ptBR } from "@/modules/messages/pt-BR";
import { writeSystemLogFireAndForget } from "@/modules/observability/lib/system-logger";
import { startCareRound } from "@/modules/pr-care/lib/round-service";

export async function POST() {
  try {
    const started = await startCareRound("manual");
    if (started.status === "busy") {
      return NextResponse.json({ error: ptBR.prCare.busy }, { status: 409 });
    }
    // A round can take as long as its agents; the page follows it through /api/prs/care/rounds.
    void started.done;
    return NextResponse.json({ roundId: started.roundId }, { status: 202 });
  } catch (error) {
    writeSystemLogFireAndForget({
      level: "error",
      source: "cron:pr-care",
      message: "Falha ao iniciar a rodada manual da rotina de PRs.",
      details: error instanceof Error ? error.message : error
    });
    return NextResponse.json({ error: ptBR.prCare.runFailed }, { status: 500 });
  }
}
