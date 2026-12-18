import { NextResponse } from "next/server";
import { isSameOriginJsonRequest } from "@/modules/app/lib/same-origin-json";
import { ptBR } from "@/modules/messages/pt-BR";
import { writeSystemLogFireAndForget } from "@/modules/observability/lib/system-logger";
import { postCareManualReply, type CareManualReplyCode } from "@/modules/pr-care/lib/manual-reply";

const STATUS: Record<CareManualReplyCode, number> = {
  invalid: 400,
  unknown_item: 404,
  no_draft: 409,
  closed: 409,
  busy: 409,
  not_open: 409,
  not_author: 403,
  no_login: 503,
  unauthenticated: 401,
  gh_failed: 502
};

/** Posts the owner's approved reply for a manual item from the decisions page. Same-origin only. */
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
    const result = await postCareManualReply(body);
    if (!result.ok) {
      return NextResponse.json({ error: result.error, code: result.code }, { status: STATUS[result.code] });
    }
    return NextResponse.json({
      replyUrl: result.replyUrl,
      rereview: result.rereview,
      ...(result.rereviewError ? { rereviewError: result.rereviewError } : {})
    });
  } catch (error) {
    writeSystemLogFireAndForget({
      level: "error",
      source: "api:prs-care-reply",
      message: error instanceof Error ? error.message : String(error)
    });
    return NextResponse.json({ error: ptBR.prCare.manual.reply.gh_failed, code: "gh_failed" }, { status: 502 });
  }
}
