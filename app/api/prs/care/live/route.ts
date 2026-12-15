import { NextResponse } from "next/server";
import { getCareLiveSnapshot } from "@/modules/pr-care/lib/live-hub";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Snapshot of the live (or last) care round agent graph. */
export async function GET(): Promise<NextResponse> {
  const snapshot = await getCareLiveSnapshot();
  return NextResponse.json(snapshot);
}
