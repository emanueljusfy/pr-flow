import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PrDecisionsForm, type PrDecisionsFormItem } from "@/modules/pr-decisions/components/pr-decisions-form";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const commentUrl = "https://github.com/jusfy/jusfy-lawsuit-front/pull/256#issuecomment-7736513455";

function renderForm(items: PrDecisionsFormItem[]) {
  return render(
    <PrDecisionsForm
      repo="jusfy-lawsuit-front"
      pr={256}
      prUrl="https://github.com/jusfy/jusfy-lawsuit-front/pull/256"
      prLabel="jusfy/jusfy-lawsuit-front#256"
      stateNotice={null}
      items={items}
    />
  );
}

const item = (
  id: string,
  status: PrDecisionsFormItem["status"],
  extra: Partial<PrDecisionsFormItem> = {}
): PrDecisionsFormItem => ({
  id,
  what: `Item ${id}`,
  proposal: null,
  link: null,
  task: null,
  manual: false,
  wait: false,
  status,
  ...extra
});

describe("PrDecisionsForm", () => {
  it("offers no answer for a decision already commented or closed", () => {
    renderForm([
      item("D1", { state: "decided", action: "accept", commentUrl }),
      item("D2", { state: "closed" })
    ]);

    expect(screen.getByText("Você já aceitou.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Ver comentário/ })).toHaveAttribute("href", commentUrl);
    expect(screen.getByText(/já fechado pela rotina/)).toBeInTheDocument();
    expect(screen.queryByRole("group")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Comentar no PR" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Aceitar tudo" })).toBeDisabled();
    expect(screen.getByText("Nenhum item deste link está em aberto.")).toBeInTheDocument();
  });

  it("accepts all only among the open decisions", () => {
    renderForm([item("D1", { state: "decided", action: "reject", commentUrl }), item("D2", { state: "open" }, { task: "abrir um card" })]);

    expect(screen.getAllByRole("group")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Aceitar tudo" }));
    expect(screen.getByLabelText("Comentário que vai sair")).toHaveTextContent(/^\*\*Vou fazer:\*\* abrir um card$/);
    expect(screen.getByRole("button", { name: "Comentar no PR" })).toBeEnabled();
  });

  it("offers done instead of accept on a manual item and leaves it out of accept all", () => {
    renderForm([item("D2", { state: "open" }, { task: "fechar o #258", manual: true })]);

    expect(screen.getByText(/Só você consegue fazer isso/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Aceitar" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Aceitar tudo" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Já fiz" }));
    expect(screen.getByLabelText("Comentário que vai sair")).toHaveTextContent(/^\*\*Já fiz:\*\* fechar o #258$/);
  });

  it("wait item is read-only", () => {
    renderForm([
      item("D3", { state: "open" }, {
        what: "depende do jusfy-lawsuit#622 subir em prd",
        wait: true
      })
    ]);

    expect(screen.getByTestId("pr-decision-wait-D3")).toHaveTextContent(/Nada pra você fazer agora/);
    expect(screen.getByText("depende do jusfy-lawsuit#622 subir em prd")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Aceitar" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Recusar" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Já fiz" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Aceitar tudo" })).toBeDisabled();
  });

  it("manual item copy", () => {
    renderForm([item("D2", { state: "open" }, { task: "pedir permissão ao SRE", manual: true })]);
    expect(screen.getByText(/Só você consegue fazer isso/)).toBeInTheDocument();
    expect(screen.queryByText(/decisão/i)).not.toBeInTheDocument();
  });
});
