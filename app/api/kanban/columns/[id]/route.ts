import {
  handleKanbanRoute,
  kanbanErrorResponse,
  parseBody,
  readJsonBody
} from "@/modules/kanban/lib/kanban-http";
import { deleteColumn, renameColumn } from "@/modules/kanban/lib/kanban-service";
import { kanbanClientIdQuerySchema, kanbanColumnPatchBodySchema } from "@/modules/kanban/lib/validation";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

export function PATCH(request: Request, context: RouteContext): Promise<Response> {
  return handleKanbanRoute(async () => {
    const { id } = await context.params;
    const parsed = parseBody(kanbanColumnPatchBodySchema, await readJsonBody(request));
    if ("response" in parsed) {
      return parsed.response;
    }
    const column = renameColumn({ source: "user", clientId: parsed.data.clientId }, id, parsed.data.name);
    return Response.json({ column });
  });
}

export function DELETE(request: Request, context: RouteContext): Promise<Response> {
  return handleKanbanRoute(async () => {
    const { id } = await context.params;
    const clientId = kanbanClientIdQuerySchema.safeParse(new URL(request.url).searchParams.get("clientId"));
    if (!clientId.success) {
      return kanbanErrorResponse(400, "invalid_body", "clientId is required");
    }
    deleteColumn({ source: "user", clientId: clientId.data }, id);
    return new Response(null, { status: 204 });
  });
}
