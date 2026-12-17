import { NextResponse } from "next/server";
import { ptBR } from "@/modules/messages/pt-BR";
import { sanitizeErrorForLog } from "@/modules/observability/lib/log-sanitize";
import { writeSystemLogFireAndForget } from "@/modules/observability/lib/system-logger";
import { kickCareDecisionApply } from "@/modules/pr-care/lib/decision-apply";
import {
  PrDecisionsError,
  postPrDecisionsComment,
  type PrDecisionsErrorCode
} from "@/modules/pr-decisions/lib/pr-decisions-service";
import { prDecisionsBodySchema } from "@/modules/pr-decisions/lib/pr-decisions-validation";

const API_PRS_DECISIONS_LOG_SOURCE = "api:prs-decisions";
const copy = ptBR.prDecisions.errors;

const STATUS_BY_CODE: Record<PrDecisionsErrorCode, number> = {
  no_login: 503,
  not_open: 409,
  not_author: 403,
  already_decided: 409,
  unauthenticated: 401,
  gh_failed: 502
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

  const parsed = prDecisionsBodySchema.safeParse(json);
  if (!parsed.success) {
    const first = parsed.error.issues[0]?.message;
    return NextResponse.json(
      { error: first ?? copy.invalidBody, issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const { repo, pr, decisions } = parsed.data;
  try {
    const result = await postPrDecisionsComment(parsed.data);
    try {
      kickCareDecisionApply({
        repo,
        pr,
        ids: decisions.map((decision) => decision.id)
      });
    } catch {
      // Apply kick must not flip the successful comment response.
    }
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof PrDecisionsError) {
      writeSystemLogFireAndForget({
        level: "warn",
        source: API_PRS_DECISIONS_LOG_SOURCE,
        message: error.message,
        details: { repo, pr, code: error.code }
      });
      return NextResponse.json({ error: error.message, code: error.code }, { status: STATUS_BY_CODE[error.code] });
    }
    writeSystemLogFireAndForget({
      level: "error",
      source: API_PRS_DECISIONS_LOG_SOURCE,
      message: copy.unexpected,
      details: { repo, pr, error: sanitizeErrorForLog(error) }
    });
    return NextResponse.json({ error: copy.unexpected }, { status: 500 });
  }
}
