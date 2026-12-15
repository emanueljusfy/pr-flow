import { NextResponse } from "next/server";
import { listCareRounds } from "@/modules/pr-care/lib/repository";

export async function GET() {
  return NextResponse.json(await listCareRounds());
}
