import { NextResponse } from "next/server";
import { careRoundsListQuerySchema } from "@/modules/pr-care/lib/config-validation";
import { countCareRounds, hasRunningCareRound, listCareRounds } from "@/modules/pr-care/lib/repository";
import { ptBR } from "@/modules/messages/pt-BR";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const parsed = careRoundsListQuerySchema.safeParse(Object.fromEntries(url.searchParams));
  if (!parsed.success) {
    return NextResponse.json({ error: ptBR.prCare.validation.roundsQuery }, { status: 400 });
  }

  const { page, limit } = parsed.data;
  const offset = (page - 1) * limit;
  const [rounds, total, hasRunning] = await Promise.all([
    listCareRounds(limit, offset),
    countCareRounds(),
    hasRunningCareRound()
  ]);

  return NextResponse.json({
    rounds,
    total,
    page,
    pageSize: limit,
    hasRunning
  });
}
