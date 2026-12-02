import { NextResponse } from "next/server";
import {
  getRepositoryCatalog,
  setRepositoryMonitoringEnabled
} from "@/modules/settings/lib/repository-discovery-service";
import {
  formatRepositoryMonitoringZodError,
  repositoryMonitoringToggleSchema
} from "@/modules/settings/lib/repository-monitoring-validation";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const q = url.searchParams.get("q") ?? undefined;

  const result = await getRepositoryCatalog({ q });
  if (result.status === "unavailable") {
    return NextResponse.json({ error: result.message }, { status: 503 });
  }

  return NextResponse.json({ repositories: result.repositories });
}

export async function PUT(request: Request) {
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const parsed = repositoryMonitoringToggleSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { errors: formatRepositoryMonitoringZodError(parsed.error) },
      { status: 400 }
    );
  }

  const result = await setRepositoryMonitoringEnabled(parsed.data);
  if (result.status === "invalid") {
    return NextResponse.json({ error: result.message }, { status: 400 });
  }
  if (result.status === "not_found") {
    return NextResponse.json({ error: result.message }, { status: 404 });
  }
  if (result.status === "unavailable") {
    return NextResponse.json({ error: result.message }, { status: 503 });
  }

  return NextResponse.json({ repository: result.repository });
}
