import { handleKanbanRoute, parseBody, readJsonBody } from "@/modules/kanban/lib/kanban-http";
import { reorderColumns } from "@/modules/kanban/lib/kanban-service";
import { kanbanColumnOrderBodySchema } from "@/modules/kanban/lib/validation";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export function PUT(request: Request): Promise<Response> {
  return handleKanbanRoute(async () => {
    const parsed = parseBody(kanbanColumnOrderBodySchema, await readJsonBody(request));
    if ("response" in parsed) {
      return parsed.response;
    }
    const board = reorderColumns(
      { source: "user", clientId: parsed.data.clientId },
      parsed.data.columnIds
    );
    return Response.json({ board });
  });
}
