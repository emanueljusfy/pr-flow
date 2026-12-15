import { handleKanbanRoute, parseBody, readJsonBody } from "@/modules/kanban/lib/kanban-http";
import { createCard } from "@/modules/kanban/lib/kanban-service";
import { kanbanCardCreateBodySchema } from "@/modules/kanban/lib/validation";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export function POST(request: Request): Promise<Response> {
  return handleKanbanRoute(async () => {
    const parsed = parseBody(kanbanCardCreateBodySchema, await readJsonBody(request));
    if ("response" in parsed) {
      return parsed.response;
    }
    const card = createCard(
      { source: "user", clientId: parsed.data.clientId },
      parsed.data.columnId,
      parsed.data.title,
      parsed.data.description,
      parsed.data.position
    );
    return Response.json({ card }, { status: 201 });
  });
}
