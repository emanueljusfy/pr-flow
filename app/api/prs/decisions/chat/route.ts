import { NextResponse } from "next/server";
import { ptBR } from "@/modules/messages/pt-BR";
import { sanitizeErrorForLog } from "@/modules/observability/lib/log-sanitize";
import { writeSystemLogFireAndForget } from "@/modules/observability/lib/system-logger";
import {
  PrDecisionsChatError,
  runPrDecisionsChat,
  type PrDecisionsChatErrorCode
} from "@/modules/pr-decisions/lib/pr-decisions-chat-service";
import { prDecisionsChatBodySchema } from "@/modules/pr-decisions/lib/pr-decisions-chat-validation";

const LOG_SOURCE = "api:prs-decisions-chat";
const copy = ptBR.prDecisions.errors;
const chatCopy = ptBR.prDecisions.chat.errors;

const STATUS_BY_CODE: Record<PrDecisionsChatErrorCode, number> = {
  agent_unsupported: 503,
  agent_missing: 503,
  agent_failed: 502,
  gh_failed: 502,
  unauthenticated: 401
};

/** Blocks cross-site form posts: JSON content type only, and same origin when the browser sends Origin. */
function isSameOriginJsonRequest(request: Request): boolean {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("application/json")) {
    return false;
  }
  const origin = request.headers.get("origin");
  if (!origin) {
    return true;
  }
  try {
    return new URL(origin).host === (request.headers.get("host") ?? new URL(request.url).host);
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  if (!isSameOriginJsonRequest(request)) {
    return NextResponse.json({ error: copy.forbiddenOrigin }, { status: 403 });
  }

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: copy.invalidBody }, { status: 400 });
  }

  const parsed = prDecisionsChatBodySchema.safeParse(json);
  if (!parsed.success) {
    const first = parsed.error.issues[0]?.message;
    return NextResponse.json(
      { error: first ?? copy.invalidBody, issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const { repo, pr, decisionId } = parsed.data;
  try {
    const result = await runPrDecisionsChat(parsed.data);
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof PrDecisionsChatError) {
      writeSystemLogFireAndForget({
        level: "warn",
        source: LOG_SOURCE,
        message: error.message,
        details: { repo, pr, decisionId, code: error.code }
      });
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: STATUS_BY_CODE[error.code] }
      );
    }
    writeSystemLogFireAndForget({
      level: "error",
      source: LOG_SOURCE,
      message: chatCopy.unexpected,
      details: { repo, pr, decisionId, error: sanitizeErrorForLog(error) }
    });
    return NextResponse.json({ error: chatCopy.unexpected }, { status: 500 });
  }
}
