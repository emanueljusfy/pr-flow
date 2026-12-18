import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PrDecisionsForm, type PrDecisionsFormItem } from "@/modules/pr-decisions/components/pr-decisions-form";
import { ptBR } from "@/modules/messages/pt-BR";
import { runbook } from "./pr-care-manual-fixtures";

const refresh = vi.fn();
const toastSuccess = vi.fn();
const toastError = vi.fn();

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("sonner", () => ({ toast: { success: (...args: unknown[]) => toastSuccess(...args), error: (...args: unknown[]) => toastError(...args) } }));

const copy = ptBR.prDecisions.manual;
const PROMPT = "Você vai executar uma ação manual de um PR do Emanuel… curl -s -X POST …/api/prs/care/actions/feedback";
const PR_URL = "https://github.com/jusfy/jusfy-lawsuit-front/pull/256";

function manual(extra: Partial<PrDecisionsFormItem> = {}): PrDecisionsFormItem {
  return {
    id: "D1",
    what: "Rodar ANALYZE antes de subir a PR",
    proposal: null,
    task: "Rodar ANALYZE no banco de stg",
    manual: true,
    wait: false,
    link: `${PR_URL}#discussion_r100`,
    status: { state: "open" },
    requestedBy: "leocaldeirajusfy",
    runbook,
    handoffPrompt: PROMPT,
    ...extra
  };
}

function renderForm(items: PrDecisionsFormItem[]) {
  return render(
    <PrDecisionsForm
      repo="jusfy-lawsuit-front"
      pr={256}
      prUrl={PR_URL}
      prLabel="jusfy/jusfy-lawsuit-front#256"
      stateNotice={null}
      items={items}
    />
  );
}

beforeEach(() => {
  refresh.mockReset();
  toastSuccess.mockReset();
  toastError.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("manual item on /prs/decisoes", () => {
  it("shows the runbook of an open manual item", () => {
    renderForm([manual()]);
    expect(screen.getByText(copy.runbookTitle)).toBeInTheDocument();
    expect(screen.getByText("atualizar as estatísticas do banco")).toBeInTheDocument();
    expect(screen.getByText(ptBR.prCare.manual.handoff.envLabel.stg)).toBeInTheDocument();
    expect(screen.getByText("psql -c 'ANALYZE lawsuit.processos'")).toBeInTheDocument();
    expect(screen.getByText("ANALYZE concluído sem erro")).toBeInTheDocument();
    expect(screen.getByText("saída completa do comando")).toBeInTheDocument();
  });

  it("keeps the prompt and the feedback form without a runbook", () => {
    renderForm([manual({ runbook: null, steps: ["rodar ANALYZE"] })]);
    expect(screen.getByText(copy.noRunbook)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: copy.copyPromptAriaLabel("D1") })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: copy.feedbackAria("D1") })).toBeInTheDocument();
  });

  it("copies the handoff prompt and confirms it", async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    renderForm([manual()]);
    fireEvent.click(screen.getByRole("button", { name: copy.copyPromptAriaLabel("D1") }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(PROMPT));
    expect(toastSuccess).toHaveBeenCalledWith(copy.copiedPrompt);
  });

  it("polls the page every 5 seconds while a feedback is analysed", () => {
    vi.useFakeTimers();
    const analysing = manual({ feedback: { text: "ANALYZE ok", source: "owner", at: "2026-12-15T13:00:00.000Z" } });
    const { rerender } = renderForm([analysing]);
    expect(screen.getByRole("status")).toHaveTextContent(copy.analyzing);

    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(refresh).toHaveBeenCalledTimes(1);

    // The routine saved the draft: the next refresh shows it without a reload.
    const answered = manual({
      feedback: analysing.feedback,
      draft: { text: "Rodei o ANALYZE no stg.", status: "ready", at: "2026-12-15T13:05:00.000Z", feedbackAt: "2026-12-15T13:00:00.000Z" }
    });
    rerender(
      <PrDecisionsForm repo="jusfy-lawsuit-front" pr={256} prUrl={PR_URL} prLabel="jusfy/jusfy-lawsuit-front#256" stateNotice={null} items={[answered]} />
    );
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: copy.draftAria("D1") })).toHaveValue("Rodei o ANALYZE no stg.");
  });

  it("shows the posted reply and its link", async () => {
    const replyUrl = `${PR_URL}#discussion_r901`;
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ replyUrl, rereview: [] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const answered = manual({
      feedback: { text: "ANALYZE ok", source: "owner", at: "2026-12-15T13:00:00.000Z" },
      draft: { text: "Rodei o ANALYZE no stg.", status: "ready", at: "2026-12-15T13:05:00.000Z", feedbackAt: "2026-12-15T13:00:00.000Z" }
    });
    renderForm([answered]);
    const draftBox = screen.getByRole("textbox", { name: copy.draftAria("D1") });
    fireEvent.change(draftBox, { target: { value: "Rodei o ANALYZE no stg: 12 tabelas." } });
    fireEvent.click(screen.getByRole("button", { name: copy.postReplyAriaLabel("D1") }));

    expect(await screen.findByText(copy.replyPosted)).toBeInTheDocument();
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toMatchObject({ repo: "jusfy-lawsuit-front", pr: 256, id: "D1", text: "Rodei o ANALYZE no stg: 12 tabelas." });
    expect(screen.getByRole("link", { name: new RegExp(copy.replyLink) })).toHaveAttribute("href", replyUrl);
  });
});
