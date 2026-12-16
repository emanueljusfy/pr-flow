import { NextResponse } from "next/server";
import {
  getRepositoryCatalog,
  setRepositoryActions
} from "@/modules/settings/lib/repository-discovery-service";
import {
  formatRepositoryMonitoringZodError,
  repositoryActionsUpdateSchema,
  repositoryMonitoringToggleSchema
} from "@/modules/settings/lib/repository-monitoring-validation";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const q = url.searchParams.get("q") ?? undefined;

  const result = await getRepositoryCatalog({ q });
  if (result.status === "unavailable") {
    return NextResponse.json({ error: result.message }, { status: 503 });
  }

  return NextResponse.json({
    repositories: result.repositories,
    cwd: result.cwd,
    authorSuggestions: result.authorSuggestions
  });
}

export async function PUT(request: Request) {
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const legacy = repositoryMonitoringToggleSchema.safeParse(json);
  if (legacy.success) {
    const result = await setRepositoryActions({
      repository: legacy.data.repository,
      monitorEnabled: legacy.data.enabled
    });
    return respondUpdate(result);
  }

  const parsed = repositoryActionsUpdateSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { errors: formatRepositoryMonitoringZodError(parsed.error), error: "Dados inválidos." },
      { status: 400 }
    );
  }

  const result = await setRepositoryActions(parsed.data);
  return respondUpdate(result);
}

function respondUpdate(
  result: Awaited<ReturnType<typeof setRepositoryActions>>
): NextResponse {
  if (result.status === "invalid") {
    return NextResponse.json({ error: result.message }, { status: 400 });
  }
  if (result.status === "not_found") {
    return NextResponse.json({ error: result.message }, { status: 404 });
  }
  if (result.status === "unavailable") {
    return NextResponse.json({ error: result.message }, { status: 503 });
  }

  return NextResponse.json({
    ...(result.repository ? { repository: result.repository } : {}),
    ...(result.cwd !== undefined ? { cwd: result.cwd } : {})
  });
}
