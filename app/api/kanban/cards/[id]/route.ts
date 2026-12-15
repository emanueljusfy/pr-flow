import {
  handleKanbanRoute,
  kanbanErrorResponse,
  parseBody,
  readJsonBody
} from "@/modules/kanban/lib/kanban-http";
import { deleteCard, updateCard } from "@/modules/kanban/lib/kanban-service";
import { kanbanCardPatchBodySchema, kanbanClientIdQuerySchema } from "@/modules/kanban/lib/validation";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

export function PATCH(request: Request, context: RouteContext): Promise<Response> {
  return handleKanbanRoute(async () => {
    const { id } = await context.params;
    const parsed = parseBody(kanbanCardPatchBodySchema, await readJsonBody(request));
    if ("response" in parsed) {
      return parsed.response;
    }
    const card = updateCard(
      { source: "user", clientId: parsed.data.clientId },
      id,
      { title: parsed.data.title, description: parsed.data.description }
    );
    return Response.json({ card });
  });
}

export function DELETE(request: Request, context: RouteContext): Promise<Response> {
  return handleKanbanRoute(async () => {
    const { id } = await context.params;
    const clientId = kanbanClientIdQuerySchema.safeParse(new URL(request.url).searchParams.get("clientId"));
    if (!clientId.success) {
      return kanbanErrorResponse(400, "invalid_body", "clientId is required");
    }
    deleteCard({ source: "user", clientId: clientId.data }, id);
    return new Response(null, { status: 204 });
  });
}
