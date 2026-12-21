import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const loadPrDecisionStatuses = vi.fn();

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/modules/pr-decisions/lib/pr-decisions-service", () => ({
  loadPrDecisionStatuses: (...args: unknown[]) => loadPrDecisionStatuses(...args)
}));
vi.mock("@/modules/pr-decisions/lib/pr-decisions-header", () => ({
  loadPrDecisionsHeader: vi.fn(async () => ({ title: "Migrar cache de sessões", review: null, sha: null }))
}));

beforeEach(() => {
  loadPrDecisionStatuses.mockReset();
  loadPrDecisionStatuses.mockResolvedValue({
    lookup: {
      status: "ok",
      items: [
        {
          id: "D1",
          o_que: "Texto longo original",
          commentSummary: "Revisor pediu para usar TTL explícito no Redis.",
          concept: "TTL evita crescimento ilimitado de chaves em cache distribuído.",
          projectApplication: "As chaves de sessão do PR ficam no Redis compartilhado do cluster.",
          fazer: "adicionar TTL de 1 hora nas chaves de sessão",
          wait: false,
          blocking: true,
          link: "https://github.com/jusfy/jusfy-lawsuit-front/pull/256#discussion_r100",
          requestedBy: "leocaldeirajusfy",
          steps: null,
          reply: null
        }
      ]
    },
    statuses: { D1: { state: "open" } },
    commentsChecked: true
  });
});

describe("/prs/decisoes page", () => {
  it("passes commentSummary, concept, and projectApplication to the decision card", async () => {
    const { default: Page } = await import("@/app/(shell)/prs/decisoes/page");
    const element = await Page({
      searchParams: Promise.resolve({ repo: "jusfy-lawsuit-front", pr: "256", ids: "D1" })
    });

    render(element);

    expect(screen.getByText("Resumo do comentário")).toBeInTheDocument();
    expect(screen.getByText("Revisor pediu para usar TTL explícito no Redis.")).toBeInTheDocument();
    expect(screen.getByText("Conceito")).toBeInTheDocument();
    expect(screen.getByText("TTL evita crescimento ilimitado de chaves em cache distribuído.")).toBeInTheDocument();
    expect(screen.getByText("Como se aplica ao projeto")).toBeInTheDocument();
    expect(
      screen.getByText("As chaves de sessão do PR ficam no Redis compartilhado do cluster.")
    ).toBeInTheDocument();
  });
});
