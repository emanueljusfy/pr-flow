import * as z from "zod";
import { isValidNotebookDay } from "@/modules/journal/lib/notebook-day";

/**
 * Runtime shapes of the journal API responses as the browser reads them.
 * A response that does not match is treated as a failed request, so a
 * malformed payload never reaches component state.
 */
const notebookDayField = z.string().refine((value) => isValidNotebookDay(value));

export const noteDtoSchema = z.object({
  id: z.string().min(1),
  notebookDay: notebookDayField,
  body: z.string(),
  createdAt: z.string(),
  updatedAt: z.string()
});

export const noteResponseSchema = z.object({
  note: noteDtoSchema.nullable()
});

export const noteFieldErrorsResponseSchema = z.object({
  errors: z.record(z.string(), z.string())
});

export const noteConflictResponseSchema = z.object({
  error: z.string().min(1)
});

export const noteDaysResponseSchema = z.object({
  notebookDays: z.array(notebookDayField)
});

export type NoteDto = z.infer<typeof noteDtoSchema>;
export type NoteResponse = z.infer<typeof noteResponseSchema>;

/** Saved note from POST/PATCH, or `null` when the payload is not a note. */
export function parseNoteDto(payload: unknown): NoteDto | null {
  const result = noteDtoSchema.safeParse(payload);
  return result.success ? result.data : null;
}

/** `{ note }` from the day lookup, or `null` when the payload is malformed. */
export function parseNoteResponse(payload: unknown): NoteResponse | null {
  const result = noteResponseSchema.safeParse(payload);
  return result.success ? result.data : null;
}

/** Field errors of a 400, or `null` when the payload carries no errors map. */
export function parseNoteFieldErrors(payload: unknown): Record<string, string> | null {
  const result = noteFieldErrorsResponseSchema.safeParse(payload);
  return result.success ? result.data.errors : null;
}

/** Message of a 409, or `null` when the payload carries none. */
export function parseNoteConflictMessage(payload: unknown): string | null {
  const result = noteConflictResponseSchema.safeParse(payload);
  return result.success ? result.data.error : null;
}

/** Days that have a note, or `null` when the payload is malformed. */
export function parseNoteDays(payload: unknown): string[] | null {
  const result = noteDaysResponseSchema.safeParse(payload);
  return result.success ? result.data.notebookDays : null;
}
