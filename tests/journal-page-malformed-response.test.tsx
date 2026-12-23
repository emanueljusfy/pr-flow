import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { JournalPage } from "@/modules/journal/components/journal-page";
import { mockJournalFetch, noteFetchCalls } from "@/tests/journal-page-fetch";

vi.mock("sonner", () => ({
  toast: {
    error: vi.fn(),
    success: vi.fn()
  }
}));

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams()
}));

vi.mock("@/modules/journal/lib/notebook-day", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/modules/journal/lib/notebook-day")>();
  return {
    ...actual,
    todayLocalDateString: () => "2026-05-28"
  };
});

const SAVE_FAILED = "Não foi possível salvar a Note.";
const LOAD_FAILED = "Não foi possível carregar a Note deste Notebook day.";

const existing = {
  id: "note-1",
  notebookDay: "2026-05-28",
  body: "Original",
  createdAt: "2026-05-28T11:00:00.000Z",
  updatedAt: "2026-05-28T11:00:00.000Z"
};

async function typeAndFlushAutosave(text: string) {
  fireEvent.change(screen.getByLabelText(/corpo da nota/i), { target: { value: text } });
  vi.useFakeTimers();
  await act(async () => {
    vi.advanceTimersByTime(500);
    await Promise.resolve();
  });
  vi.useRealTimers();
}

describe("JournalPage malformed responses", () => {
  beforeEach(() => {
    vi.mocked(toast.error).mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it.each([
    ["an error payload without body", { message: "Internal error" }],
    ["a note whose body is not a string", { ...existing, body: 42 }],
    ["a null payload", null]
  ])("keeps the unsaved text and reports the save error when autosave returns %s", async (_label, payload) => {
    const fetchMock = mockJournalFetch([
      { body: { note: existing } },
      { status: 200, body: payload }
    ]);

    render(<JournalPage />);
    await waitFor(() => expect(screen.getByLabelText(/corpo da nota/i)).toHaveValue("Original"));

    await typeAndFlushAutosave("Unsaved text");

    await waitFor(() => expect(noteFetchCalls(fetchMock)).toHaveLength(2));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(SAVE_FAILED));
    expect(screen.getByLabelText(/corpo da nota/i)).toHaveValue("Unsaved text");
    expect(screen.queryByRole("status", { name: "Salvo" })).not.toBeInTheDocument();
  });

  it("keeps the unsaved text when a 400 response has no errors map", async () => {
    const fetchMock = mockJournalFetch([
      { body: { note: existing } },
      { status: 400, body: { message: "Bad request" } }
    ]);

    render(<JournalPage />);
    await waitFor(() => expect(screen.getByLabelText(/corpo da nota/i)).toHaveValue("Original"));

    await typeAndFlushAutosave("Unsaved text");

    await waitFor(() => expect(noteFetchCalls(fetchMock)).toHaveLength(2));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(SAVE_FAILED));
    expect(screen.getByLabelText(/corpo da nota/i)).toHaveValue("Unsaved text");
  });

  it("keeps the unsaved text when the note re-read after a 409 is malformed", async () => {
    const fetchMock = mockJournalFetch([
      { body: { note: null } },
      { status: 409, body: {} },
      { body: { note: { id: "note-1" } } }
    ]);

    render(<JournalPage />);
    await waitFor(() =>
      expect(screen.getByRole("status", { name: "Caderno vazio" })).toBeInTheDocument()
    );
    fireEvent.click(screen.getByRole("button", { name: "Criar nota" }));

    await typeAndFlushAutosave("Unsaved text");

    await waitFor(() => expect(noteFetchCalls(fetchMock)).toHaveLength(3));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(SAVE_FAILED));
    expect(screen.getByLabelText(/corpo da nota/i)).toHaveValue("Unsaved text");
  });

  it("reports the load error instead of opening the editor on a malformed day payload", async () => {
    mockJournalFetch([{ body: { note: { id: "note-1", body: 42 } } }]);

    render(<JournalPage />);

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(LOAD_FAILED));
    expect(screen.getByRole("status", { name: "Caderno vazio" })).toBeInTheDocument();
    expect(screen.queryByLabelText(/corpo da nota/i)).not.toBeInTheDocument();
  });
});
