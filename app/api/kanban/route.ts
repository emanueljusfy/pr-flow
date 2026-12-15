import { handleKanbanRoute } from "@/modules/kanban/lib/kanban-http";
import { getBoard } from "@/modules/kanban/lib/kanban-service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export function GET(): Promise<Response> {
  return handleKanbanRoute(() => Response.json({ board: getBoard() }));
}
