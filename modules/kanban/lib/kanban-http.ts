import type { z } from "zod";
import { ptBR } from "@/modules/messages/pt-BR";
import { KanbanError, type KanbanErrorCode } from "@/modules/kanban/lib/kanban-service";

export function kanbanErrorResponse(status: number, error: KanbanErrorCode, message: string): Response {
  return Response.json({ error, message }, { status });
}

export async function readJsonBody(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return undefined;
  }
}

const STATUS_BY_CODE = {
  not_found: 404,
  invalid_body: 400,
  column_not_empty: 409,
  last_column: 409
} as const;

export async function handleKanbanRoute(run: () => Promise<Response> | Response): Promise<Response> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof KanbanError) {
      return kanbanErrorResponse(STATUS_BY_CODE[error.code], error.code, error.message);
    }
    throw error;
  }
}

export function parseBody<T>(schema: z.ZodType<T>, body: unknown): { data: T } | { response: Response } {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return {
      response: kanbanErrorResponse(400, "invalid_body", ptBR.kanban.errors.invalidBody(parsed.error.message))
    };
  }
  return { data: parsed.data };
}
