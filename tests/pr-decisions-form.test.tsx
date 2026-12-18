import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PrDecisionsForm, type PrDecisionsFormItem } from "@/modules/pr-decisions/components/pr-decisions-form";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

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

  it("offers done instead of accept on a manual item", () => {
    renderForm([item("D2", { state: "open" }, { task: "fechar o #258", manual: true })]);

    expect(screen.getByText(/Só você consegue fazer isso/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Aceitar" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Aceitar tudo" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Já fiz" }));
    expect(screen.getByLabelText("Comentário que vai sair")).toHaveTextContent(/^\*\*Já fiz:\*\* fechar o #258$/);
  });

  it("marks every manual item as done when only manual items are open", () => {
    renderForm([
      item("D1", { state: "open" }, { task: "conferir as envs", manual: true }),
      item("D2", { state: "open" }, { task: "rodar o EXPLAIN", manual: true })
    ]);

    expect(screen.getByText("0 de 2 decididos")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Marcar tudo como “Já fiz”" }));
    expect(screen.getByLabelText("Comentário que vai sair")).toHaveTextContent(
      /^\*\*Já fiz:\*\* conferir as envs\s+\*\*Já fiz:\*\* rodar o EXPLAIN$/
    );
    expect(screen.getByText("2 de 2 decididos")).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Progresso" })).toHaveAttribute("aria-valuenow", "100");
  });

  it("accepts decisions and marks manual items done together on a mixed PR", () => {
    renderForm([
      item("D1", { state: "open" }, { task: "abrir um card" }),
      item("D2", { state: "open" }, { task: "fechar o #258", manual: true }),
      item("D3", { state: "open" }, { what: "esperando o Leo", wait: true })
    ]);

    fireEvent.click(screen.getByRole("button", { name: "Aceitar e marcar tudo como feito" }));
    expect(screen.getByLabelText("Comentário que vai sair")).toHaveTextContent(
      /^\*\*Vou fazer:\*\* abrir um card\s+\*\*Já fiz:\*\* fechar o #258$/
    );
    expect(screen.getByText("2 de 2 decididos")).toBeInTheDocument();
  });

  it("tells apart an item still waiting from one left out on purpose", () => {
    renderForm([item("D1", { state: "open" }, { task: "abrir um card" })]);

    expect(screen.getByText("Aguardando sua decisão")).toBeInTheDocument();
    expect(screen.getByText(/Escolha uma resposta em pelo menos um item/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Sem resposta" }));
    expect(screen.getByText("Fica de fora do comentário")).toBeInTheDocument();
    expect(screen.getByText("1 de 1 decididos")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Comentar no PR" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Recusar" }));
    expect(screen.getByText("Vai no comentário como recusado")).toBeInTheDocument();
  });

  it("shows the details the routine wrote for an item", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const review = "https://github.com/jusfy/jusfy-lawsuit/pull/677#pullrequestreview-1";
    renderForm([
      item("D4", { state: "open" }, {
        what: "O Leo quer confirmação das envs em prd.",
        task: "conferir as envs",
        manual: true,
        title: "Conferir as envs do consumir-prazos em prd",
        blocking: true,
        requestedBy: "leocaldeirajusfy",
        history: [{ label: "Review 13:38", url: review, tone: "problem" }],
        steps: ["Conferir as envs nos pods", "Responder ao Leo"],
        reply: "Envs conferidas em prd."
      })
    ]);

    expect(screen.getByRole("heading", { name: "Conferir as envs do consumir-prazos em prd" })).toBeInTheDocument();
    expect(screen.getByText("O Leo quer confirmação das envs em prd.")).toBeInTheDocument();
    expect(screen.getByText("Bloqueante")).toBeInTheDocument();
    expect(screen.getByText("Pedido por leocaldeirajusfy")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Review 13:38" })).toHaveAttribute("href", review);
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual(
      expect.arrayContaining(["Conferir as envs nos pods", "Responder ao Leo"])
    );
    expect(screen.getByText("Envs conferidas em prd.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Copiar a resposta sugerida de D4" }));
    expect(writeText).toHaveBeenCalledWith("Envs conferidas em prd.");
    expect(await screen.findByText("Copiado")).toBeInTheDocument();
  });

  it("falls back to the task as headline and the full text as context on older items", () => {
    renderForm([
      item("D1", { state: "open" }, { what: "Contexto longo do revisor", task: "abrir um card", proposal: "Sugiro (a)" })
    ]);

    expect(screen.getByRole("heading", { name: "Abrir um card" })).toBeInTheDocument();
    expect(screen.getByText("Contexto longo do revisor")).toBeInTheDocument();
    expect(screen.getByText("Sugiro (a)")).toBeInTheDocument();
    expect(screen.getByText("Decisão")).toBeInTheDocument();
    expect(screen.queryByText("Bloqueante")).not.toBeInTheDocument();
    expect(screen.queryByText("Não bloqueia")).not.toBeInTheDocument();
    expect(screen.queryByText("Resposta sugerida")).not.toBeInTheDocument();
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
