import { NextResponse } from "next/server";
import { isSameOriginJsonRequest } from "@/modules/app/lib/same-origin-json";
import { ptBR } from "@/modules/messages/pt-BR";
import { writeSystemLogFireAndForget } from "@/modules/observability/lib/system-logger";
import { submitCareFeedback, type CareFeedbackErrorCode } from "@/modules/pr-care/lib/manual-feedback";

const STATUS: Record<CareFeedbackErrorCode, number> = {
  invalid: 400,
  unknown_item: 404,
  closed: 409,
  unavailable: 503
};

/**
 * Stores what came back for a manual item (owner form or another agent) and starts the apply that
 * drafts the reply. Answers 202 before the agent runs.
 */
export async function POST(request: Request) {
  if (!isSameOriginJsonRequest(request)) {
    return NextResponse.json({ error: ptBR.prCare.manual.forbiddenOrigin, code: "forbidden" }, { status: 403 });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  try {
    const result = await submitCareFeedback(body);
    if (!result.ok) {
      return NextResponse.json({ error: result.error, code: result.code }, { status: STATUS[result.code] });
    }
    return NextResponse.json({ status: result.status, applying: result.applying }, { status: 202 });
  } catch (error) {
    writeSystemLogFireAndForget({
      level: "error",
      source: "api:prs-care-feedback",
      message: error instanceof Error ? error.message : String(error)
    });
    return NextResponse.json({ error: ptBR.prCare.manual.feedback.unavailable, code: "unavailable" }, { status: 503 });
  }
}
