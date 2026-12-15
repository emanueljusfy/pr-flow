import { handleKanbanRoute, parseBody, readJsonBody } from "@/modules/kanban/lib/kanban-http";
import { moveCard } from "@/modules/kanban/lib/kanban-service";
import { kanbanCardMoveBodySchema } from "@/modules/kanban/lib/validation";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

export function POST(request: Request, context: RouteContext): Promise<Response> {
  return handleKanbanRoute(async () => {
    const { id } = await context.params;
    const parsed = parseBody(kanbanCardMoveBodySchema, await readJsonBody(request));
    if ("response" in parsed) {
      return parsed.response;
    }
    const card = moveCard(
      { source: "user", clientId: parsed.data.clientId },
      id,
      parsed.data.columnId,
      parsed.data.position
    );
    return Response.json({ card });
  });
}
