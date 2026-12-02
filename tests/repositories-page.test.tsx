import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RepositoriesPage } from "@/modules/devtools/components/repositories-page";
import { ptBR } from "@/modules/messages/pt-BR";

const copy = ptBR.settings.repositories;

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body
  } as Response;
}

describe("RepositoriesPage", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("shows error when catalog fails", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      jsonResponse({ error: "GitHub CLI sem autenticacao." }, 503)
    );

    render(<RepositoriesPage />);

    expect(await screen.findByText("GitHub CLI sem autenticacao.")).toBeInTheDocument();
  });

  it("shows empty state when catalog empty", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse({ repositories: [] }));

    render(<RepositoriesPage />);

    expect(await screen.findByText(copy.empty)).toBeInTheDocument();
  });

  it("has no create or edit repository dialog", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      jsonResponse({
        repositories: [
          {
            repository: "acme/app",
            defaultBranch: "main",
            enabled: false,
            lastAuthoredCommitAt: null
          }
        ]
      })
    );

    render(<RepositoriesPage />);

    expect(await screen.findByText("acme/app")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Cadastrar repositório/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Editar/i)).not.toBeInTheDocument();
  });

  it("toggle on enables repository", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        jsonResponse({
          repositories: [
            {
              repository: "acme/app",
              defaultBranch: "main",
              enabled: false,
              lastAuthoredCommitAt: null
            }
          ]
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          repository: {
            repository: "acme/app",
            defaultBranch: "main",
            enabled: true,
            lastAuthoredCommitAt: null
          }
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          repositories: [
            {
              repository: "acme/app",
              defaultBranch: "main",
              enabled: true,
              lastAuthoredCommitAt: null
            }
          ]
        })
      );

    render(<RepositoriesPage />);

    const toggle = await screen.findByRole("switch", { name: copy.toggleAriaLabel("acme/app") });
    fireEvent.click(toggle);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/settings/repositories",
        expect.objectContaining({
          method: "PUT",
          body: JSON.stringify({ repository: "acme/app", enabled: true })
        })
      );
    });
  });

  it("shows search empty state", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        jsonResponse({
          repositories: [
            {
              repository: "acme/app",
              defaultBranch: "main",
              enabled: false,
              lastAuthoredCommitAt: null
            }
          ]
        })
      )
      .mockResolvedValue(jsonResponse({ repositories: [] }));

    render(<RepositoriesPage />);
    expect(await screen.findByText("acme/app")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(copy.searchAriaLabel), {
      target: { value: "zzz-nope" }
    });

    expect(await screen.findByText(copy.searchEmpty)).toBeInTheDocument();
  });

  it("clearing search restores main catalog", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        jsonResponse({
          repositories: [
            {
              repository: "acme/main",
              defaultBranch: "main",
              enabled: true,
              lastAuthoredCommitAt: null
            }
          ]
        })
      )
      .mockResolvedValueOnce(jsonResponse({ repositories: [] }))
      .mockResolvedValueOnce(
        jsonResponse({
          repositories: [
            {
              repository: "acme/main",
              defaultBranch: "main",
              enabled: true,
              lastAuthoredCommitAt: null
            }
          ]
        })
      );

    render(<RepositoriesPage />);
    expect(await screen.findByText("acme/main")).toBeInTheDocument();

    const search = screen.getByLabelText(copy.searchAriaLabel);
    fireEvent.change(search, { target: { value: "zzz" } });
    expect(await screen.findByText(copy.searchEmpty)).toBeInTheDocument();

    fireEvent.change(search, { target: { value: "" } });

    expect(await screen.findByText("acme/main")).toBeInTheDocument();
    await waitFor(() => {
      const urls = fetchMock.mock.calls.map((call) => String(call[0]));
      expect(urls.filter((url) => url === "/api/settings/repositories").length).toBeGreaterThanOrEqual(
        2
      );
    });
  });
});
