import * as z from "zod";
import { ptBR } from "@/modules/messages/pt-BR";

const kanbanErrorBodySchema = z.object({ error: z.string() });

/** Error codes of the kanban API whose cause is worth telling the user. */
const REASON_BY_CODE: Record<string, string> = {
  not_found: ptBR.kanban.toasts.reasonNotFound,
  column_not_empty: ptBR.kanban.errors.columnNotEmpty,
  last_column: ptBR.kanban.errors.lastColumn
};

/**
 * Reads the `{ error }` code of a rejected kanban API response and returns the pt-BR reason to
 * show next to the failure toast. Undefined when the body is missing, unreadable or the code
 * says nothing useful to the user (e.g. `invalid_body`).
 */
export async function readKanbanFailureReason(response: Response): Promise<string | undefined> {
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return undefined;
  }
  const parsed = kanbanErrorBodySchema.safeParse(body);
  if (!parsed.success) {
    return undefined;
  }
  return REASON_BY_CODE[parsed.data.error];
}
