import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { PrDecisionsForm, type PrDecisionsFormItem } from "@/modules/pr-decisions/components/pr-decisions-form";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const commentUrl = "https://github.com/jusfy/jusfy-lawsuit-front/pull/256#issuecomment-1";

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
  proposal: "proposta",
  link: null,
  task: null,
  manual: false,
  wait: false,
  status,
  ...extra
});

describe("PrDecisionsChatPanel", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ reply: "Resposta da IA" })
      })
    );
  });

  it("Conversar visibility", () => {
    renderForm([
      item("D1", { state: "open" }),
      item("D2", { state: "open" }, { manual: true, task: "fazer X" }),
      item("D3", { state: "open" }, { wait: true }),
      item("D4", { state: "decided", action: "accept", commentUrl }),
      item("D5", { state: "closed" })
    ]);

    expect(screen.getByRole("button", { name: "Conversar sobre o item D1" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Conversar sobre o item D2" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Conversar sobre o item D3" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Conversar sobre o item D4" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Conversar sobre o item D5" })).not.toBeInTheDocument();
  });

  it("opens panel for decisionId", () => {
    renderForm([item("D1", { state: "open" })]);
    fireEvent.click(screen.getByRole("button", { name: "Conversar sobre o item D1" }));
    expect(screen.getByTestId("pr-decisions-chat-panel")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Chat · D1" })).toBeInTheDocument();
  });

  it("sends message and appends reply", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ reply: "Pode aceitar." })
    } as Response);

    renderForm([item("D1", { state: "open" })]);
    fireEvent.click(screen.getByRole("button", { name: "Conversar sobre o item D1" }));
    fireEvent.change(screen.getByLabelText("Mensagem do chat"), { target: { value: "o que acha?" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));

    await waitFor(() => {
      expect(screen.getByText("o que acha?")).toBeInTheDocument();
      expect(screen.getByText("Pode aceitar.")).toBeInTheDocument();
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/prs/decisions/chat",
      expect.objectContaining({ method: "POST" })
    );
  });

  it("disables send while in flight", async () => {
    let resolveFetch: (value: Response) => void = () => undefined;
    vi.mocked(fetch).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve;
        })
    );

    renderForm([item("D1", { state: "open" })]);
    fireEvent.click(screen.getByRole("button", { name: "Conversar sobre o item D1" }));
    fireEvent.change(screen.getByLabelText("Mensagem do chat"), { target: { value: "oi" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));

    expect(screen.getByRole("button", { name: /Pensando/ })).toBeDisabled();
    expect(screen.getByLabelText("Mensagem do chat")).toBeDisabled();

    await act(async () => {
      resolveFetch({
        ok: true,
        json: async () => ({ reply: "ok" })
      } as Response);
    });
    await waitFor(() => {
      expect(screen.getByLabelText("Mensagem do chat")).toBeEnabled();
      expect(screen.getByRole("button", { name: "Enviar" })).toBeDisabled();
    });
    fireEvent.change(screen.getByLabelText("Mensagem do chat"), { target: { value: "outra" } });
    expect(screen.getByRole("button", { name: "Enviar" })).toBeEnabled();
  });

  it("shows error and keeps history", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ reply: "primeira" })
      } as Response)
      .mockResolvedValueOnce({
        ok: false,
        json: async () => ({ error: "agente kiro não encontrado no PATH" })
      } as Response);

    renderForm([item("D1", { state: "open" })]);
    fireEvent.click(screen.getByRole("button", { name: "Conversar sobre o item D1" }));

    fireEvent.change(screen.getByLabelText("Mensagem do chat"), { target: { value: "msg1" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
    await waitFor(() => expect(screen.getByText("primeira")).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText("Mensagem do chat"), { target: { value: "msg2" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
    await waitFor(() => expect(screen.getByTestId("pr-decisions-chat-error")).toHaveTextContent(/não encontrado/));
    expect(screen.getByText("primeira")).toBeInTheDocument();
    expect(screen.getByText("msg1")).toBeInTheDocument();
  });

  it("restores session history on reopen", async () => {
    vi.mocked(fetch).mockResolvedValueOnce({
      ok: true,
      json: async () => ({ reply: "guardei" })
    } as Response);

    const { unmount } = renderForm([item("D1", { state: "open" })]);
    fireEvent.click(screen.getByRole("button", { name: "Conversar sobre o item D1" }));
    fireEvent.change(screen.getByLabelText("Mensagem do chat"), { target: { value: "lembra?" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
    await waitFor(() => expect(screen.getByText("guardei")).toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: "Fechar chat" }));
    expect(screen.queryByTestId("pr-decisions-chat-panel")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Conversar sobre o item D1" }));
    expect(screen.getByText("lembra?")).toBeInTheDocument();
    expect(screen.getByText("guardei")).toBeInTheDocument();

    unmount();
    renderForm([item("D1", { state: "open" })]);
    fireEvent.click(screen.getByRole("button", { name: "Conversar sobre o item D1" }));
    expect(screen.queryByText("lembra?")).not.toBeInTheDocument();
  });

  it("applies compatible suggestion to form", async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ reply: "Aceite.", suggestion: { action: "accept" } })
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ reply: "Recuse.", suggestion: { action: "reject" } })
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ reply: "Marque feito.", suggestion: { action: "done" } })
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ reply: "Recuse manual.", suggestion: { action: "reject" } })
      } as Response);

    renderForm([
      item("D1", { state: "open" }, { task: "renomear" }),
      item("D2", { state: "open" }, { manual: true, task: "fechar #258" }),
      item("D3", { state: "open" }, { task: "outra decisão" }),
      item("D4", { state: "open" }, { manual: true, task: "outra manual" })
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Conversar sobre o item D1" }));
    fireEvent.change(screen.getByLabelText("Mensagem do chat"), { target: { value: "?" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));

    await waitFor(() => expect(screen.getByRole("button", { name: "Aplicar Aceitar" })).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Aplicar Aceitar" }));
    expect(screen.getByLabelText("Comentário que vai sair")).toHaveTextContent(/\*\*Vou fazer:\*\*/);

    fireEvent.click(screen.getByRole("button", { name: "Conversar sobre o item D3" }));
    fireEvent.change(screen.getByLabelText("Mensagem do chat"), { target: { value: "recusar?" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Aplicar Recusar" })).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Aplicar Recusar" }));
    expect(screen.getByLabelText("Comentário que vai sair")).toHaveTextContent(/\*\*Não vou fazer:\*\* outra decisão/);

    fireEvent.click(screen.getByRole("button", { name: "Conversar sobre o item D2" }));
    fireEvent.change(screen.getByLabelText("Mensagem do chat"), { target: { value: "e o D2?" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Aplicar Já fiz" })).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Aplicar Já fiz" }));
    expect(screen.getByLabelText("Comentário que vai sair")).toHaveTextContent(/\*\*Já fiz:\*\*/);

    fireEvent.click(screen.getByRole("button", { name: "Conversar sobre o item D4" }));
    fireEvent.change(screen.getByLabelText("Mensagem do chat"), { target: { value: "recusar manual" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Aplicar Recusar" })).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Aplicar Recusar" }));
    expect(screen.getByLabelText("Comentário que vai sair")).toHaveTextContent(/\*\*Não vou fazer:\*\* outra manual/);

    expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url) === "/api/prs/decisions")).toBe(false);
  });

  it("ignores incompatible suggestion", async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ reply: "Já fiz?", suggestion: { action: "done" } })
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ reply: "Aceite?", suggestion: { action: "accept" } })
      } as Response);

    renderForm([
      item("D1", { state: "open" }),
      item("D2", { state: "open" }, { manual: true, task: "X" })
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Conversar sobre o item D1" }));
    fireEvent.change(screen.getByLabelText("Mensagem do chat"), { target: { value: "?" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));

    await waitFor(() => expect(screen.getByText("Já fiz?")).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Aplicar Já fiz" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Conversar sobre o item D2" }));
    fireEvent.change(screen.getByLabelText("Mensagem do chat"), { target: { value: "aceitar?" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
    await waitFor(() => expect(screen.getByText("Aceite?")).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Aplicar Aceitar" })).not.toBeInTheDocument();
  });

  it("reply without suggestion", async () => {
    vi.mocked(fetch).mockResolvedValueOnce({
      ok: true,
      json: async () => ({ reply: "Só explicação." })
    } as Response);

    renderForm([item("D1", { state: "open" })]);
    fireEvent.click(screen.getByRole("button", { name: "Conversar sobre o item D1" }));
    fireEvent.change(screen.getByLabelText("Mensagem do chat"), { target: { value: "?" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));

    await waitFor(() => expect(screen.getByText("Só explicação.")).toBeInTheDocument());
    const panel = screen.getByTestId("pr-decisions-chat-panel");
    expect(within(panel).queryByRole("button", { name: /Aplicar/ })).not.toBeInTheDocument();
  });
});
