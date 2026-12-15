import { NextResponse } from "next/server";
import { writeSystemLogFireAndForget } from "@/modules/observability/lib/system-logger";
import { openCareCard } from "@/modules/pr-care/lib/card-service";

const STATUS = { invalid: 400, unknown_decision: 409, jira_off: 503, jira_failed: 502 } as const;

/** Called by the per-PR agent when an accepted decision asks for a new Jira card. */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  const result = await openCareCard(body);
  if (!result.ok) {
    if (result.code === "jira_failed") {
      writeSystemLogFireAndForget({ level: "error", source: "cron:pr-care", message: result.error });
    }
    return NextResponse.json({ error: result.error }, { status: STATUS[result.code] });
  }
  return NextResponse.json({ key: result.key, url: result.url }, { status: result.created ? 201 : 200 });
}
