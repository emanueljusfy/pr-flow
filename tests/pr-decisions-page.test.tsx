import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ptBR } from "@/modules/messages/pt-BR";
import { runbook } from "./pr-care-manual-fixtures";

const refresh = vi.fn();
const writeText = vi.fn<(text: string) => Promise<void>>(async () => {});
const loadPrDecisionStatuses = vi.fn();

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/modules/pr-decisions/lib/pr-decisions-service", () => ({
  loadPrDecisionStatuses: (...args: unknown[]) => loadPrDecisionStatuses(...args)
}));
vi.mock("@/modules/pr-decisions/lib/pr-decisions-header", () => ({
  loadPrDecisionsHeader: vi.fn(async () => ({ title: "Rodar ANALYZE", review: null, sha: null }))
}));

const copy = ptBR.prDecisions.manual;

beforeEach(() => {
  refresh.mockReset();
  writeText.mockClear();
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  loadPrDecisionStatuses.mockReset();
  loadPrDecisionStatuses.mockResolvedValue({
    lookup: {
      status: "ok",
      items: [
        {
          id: "D1",
          o_que: "Rodar ANALYZE antes de subir a PR",
          fazer: "Rodar ANALYZE no banco de stg",
          manual: true,
          wait: false,
          link: "https://github.com/jusfy/jusfy-lawsuit-front/pull/256#discussion_r100",
          requestedBy: "leocaldeirajusfy",
          steps: null,
          reply: null,
          runbook,
          feedback: { text: "ANALYZE concluído: 12 tabelas", source: "owner", at: "2026-12-15T13:00:00.000Z" },
          draft: {
            text: "Rodei o ANALYZE no stg: 12 tabelas.",
            status: "ready",
            at: "2026-12-15T13:05:00.000Z",
            feedbackAt: "2026-12-15T13:00:00.000Z"
          }
        }
      ]
    },
    statuses: { D1: { state: "open" } },
    commentsChecked: true
  });
});

describe("/prs/decisoes page", () => {
  it("passes the runbook and the draft of a manual item to the card", async () => {
    const { default: Page } = await import("@/app/(shell)/prs/decisoes/page");
    const element = await Page({
      searchParams: Promise.resolve({ repo: "jusfy-lawsuit-front", pr: "256", ids: "D1" })
    });
    render(element);

    expect(screen.getByText("atualizar as estatísticas do banco")).toBeInTheDocument();
    expect(screen.getByText(ptBR.prCare.manual.handoff.envLabel.stg)).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: copy.draftAria("D1") })).toHaveValue("Rodei o ANALYZE no stg: 12 tabelas.");

    fireEvent.click(screen.getByRole("button", { name: copy.copyPromptAriaLabel("D1") }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const prompt = String(writeText.mock.calls[0]?.[0]);
    expect(prompt).toContain("jusfy/jusfy-lawsuit-front#256 https://github.com/jusfy/jusfy-lawsuit-front/pull/256");
    expect(prompt).toContain('"id":"D1"');
    expect(prompt).toContain("Pedido por: leocaldeirajusfy");
  });
});
