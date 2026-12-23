import { NextResponse } from "next/server";
import { searchRepositoryUsers } from "@/modules/settings/lib/gh-repository-users";
import { repositoryUsersSearchQuerySchema } from "@/modules/settings/lib/repository-users-validation";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const parsed = repositoryUsersSearchQuerySchema.safeParse({
    repository: url.searchParams.get("repository") ?? "",
    q: url.searchParams.get("q") ?? ""
  });
  if (!parsed.success) {
    return NextResponse.json({ error: "Dados inválidos." }, { status: 400 });
  }

  try {
    const users = await searchRepositoryUsers(parsed.data.repository, parsed.data.q);
    return NextResponse.json({ users });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Falha ao buscar usuários no GitHub.";
    return NextResponse.json({ error: message }, { status: 503 });
  }
}
