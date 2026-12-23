import { describe, expect, it } from "vitest";
import {
  parseNoteConflictMessage,
  parseNoteDays,
  parseNoteDto,
  parseNoteFieldErrors,
  parseNoteResponse
} from "@/modules/journal/lib/note-response-validation";

const note = {
  id: "note-1",
  notebookDay: "2026-05-28",
  body: "Standup",
  createdAt: "2026-05-28T11:00:00.000Z",
  updatedAt: "2026-05-28T11:00:00.000Z"
};

describe("journal note response validation", () => {
  it("accepts a saved note, including an empty body", () => {
    expect(parseNoteDto(note)).toEqual(note);
    expect(parseNoteDto({ ...note, body: "" })).toEqual({ ...note, body: "" });
  });

  it.each([
    ["an error payload", { message: "Note not found." }],
    ["a missing body", { ...note, body: undefined }],
    ["a non-string body", { ...note, body: 42 }],
    ["an invalid notebook day", { ...note, notebookDay: "28/05/2026" }],
    ["null", null],
    ["a string", "<html>502</html>"]
  ])("rejects %s as a saved note", (_label, payload) => {
    expect(parseNoteDto(payload)).toBeNull();
  });

  it("accepts the day lookup with or without a note", () => {
    expect(parseNoteResponse({ note })).toEqual({ note });
    expect(parseNoteResponse({ note: null })).toEqual({ note: null });
  });

  it.each([
    ["a missing note key", {}],
    ["a note without body", { note: { id: "note-1" } }],
    ["null", null]
  ])("rejects %s as a day lookup", (_label, payload) => {
    expect(parseNoteResponse(payload)).toBeNull();
  });

  it("reads field errors and the conflict message only when well formed", () => {
    expect(parseNoteFieldErrors({ errors: { body: "Corpo da nota é obrigatório." } })).toEqual({
      body: "Corpo da nota é obrigatório."
    });
    expect(parseNoteFieldErrors({ message: "Bad request" })).toBeNull();
    expect(parseNoteFieldErrors({ errors: { body: 1 } })).toBeNull();
    expect(parseNoteConflictMessage({ error: "Já existe uma Note ativa." })).toBe(
      "Já existe uma Note ativa."
    );
    expect(parseNoteConflictMessage({})).toBeNull();
  });

  it("reads the days with a note only when every entry is a notebook day", () => {
    expect(parseNoteDays({ notebookDays: ["2026-05-27", "2026-05-28"] })).toEqual([
      "2026-05-27",
      "2026-05-28"
    ]);
    expect(parseNoteDays({ notebookDays: [] })).toEqual([]);
    expect(parseNoteDays({ errors: { from: "Notebook day inválido." } })).toBeNull();
    expect(parseNoteDays({ notebookDays: ["not-a-day"] })).toBeNull();
  });
});
