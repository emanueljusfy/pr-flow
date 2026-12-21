import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PrCarePanel } from "@/modules/pr-care/components/pr-care-panel";
import { CARE_ROUNDS_PAGE_SIZE } from "@/modules/pr-care/lib/domain";
import { ptBR } from "@/modules/messages/pt-BR";

const copy = ptBR.prCare;

const configPayload = {
  config: {
    enabled: true,
    intervalMinutes: 5,
    agentConcurrency: 5,
    agentId: "kiro",
    model: "claude-opus-5.5",
    nextRunAt: "2026-12-16T10:45:00.000Z",
    legacyImported: true,
    updatedAt: "2026-12-16T10:00:00.000Z"
  },
  agents: [
    { id: "claude", label: "Claude Code", binary: "claude", installed: true },
    { id: "kiro", label: "Kiro", binary: "kiro-cli", installed: true }
  ]
};

function roundDto(index: number) {
  return {
    id: `r${index}`,
    startedAt: `2026-12-15T${String(22 - Math.floor(index / 60)).padStart(2, "0")}:${String(index % 60).padStart(2, "0")}:00.000Z`,
    finishedAt: `2026-12-15T${String(22 - Math.floor(index / 60)).padStart(2, "0")}:${String(index % 60).padStart(2, "0")}:30.000Z`,
    status: "succeeded",
    trigger: "cron",
    summary: `rodada ${index}`,
    log: `log ${index}`
  };
}

const TOTAL = 12;

describe("PrCarePanel layout", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo) => {
        const url = String(input);
        if (url.includes("/api/prs/care/config")) {
          return new Response(JSON.stringify(configPayload), { status: 200 });
        }
        if (url.includes("/api/prs/care/rounds")) {
          const parsed = new URL(url, "http://localhost");
          const page = Number(parsed.searchParams.get("page") ?? "1");
          const limit = Number(parsed.searchParams.get("limit") ?? String(CARE_ROUNDS_PAGE_SIZE));
          const start = (page - 1) * limit;
          const rounds = Array.from({ length: TOTAL }, (_, index) => roundDto(index + 1)).slice(start, start + limit);
          return new Response(
            JSON.stringify({
              rounds,
              total: TOTAL,
              page,
              pageSize: limit,
              hasRunning: false
            }),
            { status: 200 }
          );
        }
        return new Response("{}", { status: 404 });
      })
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("keeps controls in the toolbar and opens rounds in a drawer", async () => {
    render(<PrCarePanel />);

    await waitFor(() => expect(screen.getByLabelText(copy.enabledLabel)).toBeInTheDocument());
    expect(screen.getByTestId("pr-care-toolbar")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: copy.runNow })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: copy.legend.openLabel })).toBeInTheDocument();
    expect(screen.queryByText(copy.roundsSheetDescription)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: copy.roundsTitle }));
    expect(await screen.findByText(copy.roundsSheetDescription)).toBeInTheDocument();
    const page1Items = await screen.findAllByRole("listitem");
    expect(page1Items).toHaveLength(10);
    expect(page1Items[0]).toHaveTextContent("rodada 1");
    expect(screen.getByTestId("pr-care-rounds-page")).toHaveTextContent(copy.roundsPage(1, 10, TOTAL));
    expect(page1Items.some((item) => item.textContent?.includes("rodada 11"))).toBe(false);
  });

  it("opens the flow legend drawer from the toolbar", async () => {
    render(<PrCarePanel />);

    await waitFor(() => expect(screen.getByRole("button", { name: copy.legend.openLabel })).toBeInTheDocument());
    expect(screen.queryByText(copy.legend.sheetDescription)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: copy.legend.openLabel }));
    expect(await screen.findByText(copy.legend.sheetDescription)).toBeInTheDocument();
    expect(screen.getByTestId("pr-care-legend-body")).toBeInTheDocument();
    expect(screen.getByTestId("pr-care-legend-item-collect")).toHaveTextContent(copy.flow.phase("collect"));
    expect(screen.getByTestId("pr-care-legend-item-collect")).toHaveTextContent(copy.legend.phase.collect);
    expect(screen.getByTestId("pr-care-legend-item-orchestrator")).toHaveTextContent(copy.legend.orchestratorLabel);
    expect(screen.getByTestId("pr-care-legend-item-ready")).toHaveTextContent(copy.flow.agentStatus("ready"));
    expect(screen.getByTestId("pr-care-legend-item-conflict")).toHaveTextContent(copy.flow.pending("conflict"));
  });

  it("paginates rounds 10 at a time in the drawer", async () => {
    render(<PrCarePanel />);
    fireEvent.click(await screen.findByRole("button", { name: copy.roundsTitle }));
    expect(await screen.findByTestId("pr-care-rounds-page")).toHaveTextContent(copy.roundsPage(1, 10, TOTAL));

    fireEvent.click(screen.getByRole("button", { name: copy.roundsNext }));
    await waitFor(() =>
      expect(screen.getByTestId("pr-care-rounds-page")).toHaveTextContent(copy.roundsPage(11, 12, TOTAL))
    );
    const page2Items = screen.getAllByRole("listitem");
    expect(page2Items).toHaveLength(2);
    expect(page2Items[0]).toHaveTextContent("rodada 11");
    expect(page2Items.some((item) => /\brodada 1\b/.test(item.textContent ?? ""))).toBe(false);
  });
});
