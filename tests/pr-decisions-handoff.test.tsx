import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PrDecisionsForm, type PrDecisionsFormItem } from "@/modules/pr-decisions/components/pr-decisions-form";
import { buildPrDecisionHandoffPrompt } from "@/modules/pr-decisions/lib/pr-decisions-handoff";
import { PR_DECISION_TEXT_MAX } from "@/modules/pr-decisions/lib/pr-decisions-validation";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const prUrl = "https://github.com/jusfy/jusfy-backend/pull/3957";
const prLabel = "jusfy/jusfy-backend#3957";
const access = "Conferir em prd, só leitura, se ainda há job nas filas Bull.";

const item: PrDecisionsFormItem = {
  id: "D2",
  what: "O Leo quer saber o estado do FT-4231 em prd.",
  title: "Estado do FT-4231 em prd",
  proposal: "Conferir e responder ao Leo.",
  steps: ["Conferir se há fluxo Bull vivo", "Responder ao Leo"],
  reply: "O FT-4231 está em Backlog.",
  requestedBy: "leocaldeirajusfy",
  task: "responder o estado do FT-4231",
  wait: false,
  link: `${prUrl}#issuecomment-1`,
  status: { state: "open" }
};

function renderItem(extra: Partial<PrDecisionsFormItem> = {}) {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  render(
    <PrDecisionsForm repo="jusfy-backend" pr={3957} prUrl={prUrl} prLabel={prLabel} stateNotice={null} items={[{ ...item, ...extra }]} />
  );
  return writeText;
}

describe("handoff prompt", () => {
  it("carries what another agent needs, the limits and what to send back", () => {
    const prompt = buildPrDecisionHandoffPrompt({ prLabel, prUrl, item: { ...item, externalAccess: access } });
    for (const part of [prUrl, item.link, item.what, access, item.proposal, "1. Conferir se há fluxo Bull vivo", item.reply]) {
      expect(prompt).toContain(part);
    }
    expect(prompt).toContain("Em produção, só leitura");
    expect(prompt).toContain(`até ${PR_DECISION_TEXT_MAX} caracteres`);
  });

  it("leaves out empty sections", () => {
    const prompt = buildPrDecisionHandoffPrompt({
      prLabel,
      prUrl,
      item: { id: "D1", what: "Contexto", task: null, proposal: null, link: null, steps: [" "] }
    });
    expect(prompt).not.toMatch(/null|undefined/);
    expect(prompt).not.toContain("Passos:");
    expect(prompt).not.toContain("O que falta conferir");
  });

  it("highlights the item that needs outside access and copies its prompt", async () => {
    const writeText = renderItem({ externalAccess: access });
    expect(screen.getByText("Precisa de acesso que a rotina não tem")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Copiar o prompt de D2 para outra IA" }));
    expect(await screen.findByText("Prompt copiado")).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining(access));
  });

  it("still offers the prompt on older items, without the highlight", () => {
    renderItem();
    expect(screen.getByRole("button", { name: "Copiar o prompt de D2 para outra IA" })).toBeInTheDocument();
    expect(screen.queryByText("Precisa de acesso que a rotina não tem")).not.toBeInTheDocument();
  });

  it("offers nothing on a decided item", () => {
    renderItem({ externalAccess: access, status: { state: "decided", action: "accept", commentUrl: prUrl } });
    expect(screen.queryByRole("button", { name: /para outra IA/ })).not.toBeInTheDocument();
  });
});
