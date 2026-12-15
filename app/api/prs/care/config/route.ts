import { NextResponse } from "next/server";
import { listCachedAiReviewAgents } from "@/modules/pr-ai-review/lib/agent-registry";
import { careAgentArgs } from "@/modules/pr-care/lib/agent";
import { validateCareConfigInput } from "@/modules/pr-care/lib/config-validation";
import { getCareConfig, updateCareConfig } from "@/modules/pr-care/lib/repository";

async function payload() {
  const agents = (await listCachedAiReviewAgents()).filter((agent) => careAgentArgs(agent.id, "m", "p") !== null);
  return { config: await getCareConfig(), agents };
}

export async function GET() {
  return NextResponse.json(await payload());
}

export async function PUT(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  const validated = validateCareConfigInput(body);
  if (!validated.ok) {
    return NextResponse.json({ error: validated.error }, { status: 400 });
  }
  const current = await getCareConfig();
  const patch = { ...validated.patch };
  // Turning the routine on runs it on the next cron tick instead of waiting a full interval.
  if (patch.enabled === true && !current.enabled) {
    patch.nextRunAt = new Date();
  }
  await updateCareConfig(patch);
  return NextResponse.json(await payload());
}
