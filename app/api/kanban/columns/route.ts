import { handleKanbanRoute, parseBody, readJsonBody } from "@/modules/kanban/lib/kanban-http";
import { createColumn } from "@/modules/kanban/lib/kanban-service";
import { kanbanColumnCreateBodySchema } from "@/modules/kanban/lib/validation";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export function POST(request: Request): Promise<Response> {
  return handleKanbanRoute(async () => {
    const parsed = parseBody(kanbanColumnCreateBodySchema, await readJsonBody(request));
    if ("response" in parsed) {
      return parsed.response;
    }
    const column = createColumn(
      { source: "user", clientId: parsed.data.clientId },
      parsed.data.name,
      parsed.data.position
    );
    return Response.json({ column }, { status: 201 });
  });
}
