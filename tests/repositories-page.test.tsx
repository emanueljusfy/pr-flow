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

const sampleRepo = {
  repository: "acme/app",
  defaultBranch: "main",
  monitorEnabled: false,
  careEnabled: false,
  reviewAuthors: null as string[] | null,
  lastAuthoredCommitAt: null as string | null
};

describe("RepositoriesPage", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("shows care monitor authors columns and cwd field", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      jsonResponse({
        repositories: [sampleRepo],
        cwd: "/home/rigon/jusfy",
        authorSuggestions: ["emanueljusfy"]
      })
    );

    render(<RepositoriesPage />);

    expect(await screen.findByText(copy.columnCare)).toBeInTheDocument();
    expect(screen.getByText(copy.columnMonitor)).toBeInTheDocument();
    expect(screen.getByText(copy.columnAuthors)).toBeInTheDocument();
    expect(screen.getByLabelText(copy.cwdAriaLabel)).toHaveValue("/home/rigon/jusfy");
    expect(screen.getByLabelText(copy.careAriaLabel("acme/app"))).toBeInTheDocument();
    expect(screen.getByLabelText(copy.monitorAriaLabel("acme/app"))).toBeInTheDocument();
    expect(screen.getByLabelText(copy.authorsAriaLabel("acme/app"))).toBeInTheDocument();
    expect(screen.getByLabelText(copy.authorsAriaLabel("acme/app"))).toHaveTextContent(
      copy.authorsOutLabel
    );
  });

  it("authors combobox lists suggestions and can add a typed login", async () => {
    const catalogPayload = {
      repositories: [{ ...sampleRepo, reviewAuthors: null }],
      cwd: null,
      authorSuggestions: ["cavanus"]
    };
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) => {
      if (init && typeof init === "object" && "method" in init && init.method === "PUT") {
        return jsonResponse({
          repository: { ...sampleRepo, reviewAuthors: ["novo-dev"] }
        });
      }
      return jsonResponse(catalogPayload);
    });

    render(<RepositoriesPage />);
    fireEvent.click(await screen.findByLabelText(copy.authorsAriaLabel("acme/app")));
    expect(await screen.findByText("cavanus")).toBeInTheDocument();
    expect(screen.getByText(copy.authorsAnyLabel)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(copy.authorsSearchAriaLabel("acme/app")), {
      target: { value: "novo-dev" }
    });
    fireEvent.click(screen.getByText(copy.authorsAddLogin("novo-dev")));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/settings/repositories",
        expect.objectContaining({
          method: "PUT",
          body: JSON.stringify({ repository: "acme/app", reviewAuthors: ["novo-dev"] })
        })
      );
    });
  });

  it("authors combobox searches GitHub users by what was typed", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.startsWith("/api/settings/repositories/authors")) {
        return jsonResponse({ users: [{ login: "felipegmotta", name: "Felipe Motta" }] });
      }
      if (init && typeof init === "object" && "method" in init && init.method === "PUT") {
        return jsonResponse({ repository: { ...sampleRepo, reviewAuthors: ["felipegmotta"] } });
      }
      return jsonResponse({ repositories: [sampleRepo], cwd: null, authorSuggestions: [] });
    });

    render(<RepositoriesPage />);
    fireEvent.click(await screen.findByLabelText(copy.authorsAriaLabel("acme/app")));
    fireEvent.change(screen.getByLabelText(copy.authorsSearchAriaLabel("acme/app")), {
      target: { value: "fe" }
    });

    fireEvent.click(await screen.findByText("felipegmotta"));
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/settings/repositories/authors?repository=acme%2Fapp&q=fe",
      expect.anything()
    );

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/settings/repositories",
        expect.objectContaining({
          method: "PUT",
          body: JSON.stringify({ repository: "acme/app", reviewAuthors: ["felipegmotta"] })
        })
      );
    });
  });

  it("open catalog fetch has no q param", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      jsonResponse({ repositories: [sampleRepo], cwd: null, authorSuggestions: [] })
    );

    render(<RepositoriesPage />);
    await screen.findByText("acme/app");

    expect(fetchMock).toHaveBeenCalledWith("/api/settings/repositories");
  });

  it("cwd field loads and saves", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ repositories: [], cwd: "/tmp/old" }))
      .mockResolvedValueOnce(jsonResponse({ cwd: "/home/rigon/jusfy" }));

    render(<RepositoriesPage />);
    const field = await screen.findByLabelText(copy.cwdAriaLabel);
    expect(field).toHaveValue("/tmp/old");
    fireEvent.change(field, { target: { value: "/home/rigon/jusfy" } });
    fireEvent.blur(field);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/settings/repositories",
        expect.objectContaining({
          method: "PUT",
          body: JSON.stringify({ cwd: "/home/rigon/jusfy" })
        })
      );
    });
  });

  it("search shows repo that can be imported by an action", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("q=lawsuit")) {
        return jsonResponse({
          repositories: [{ ...sampleRepo, repository: "jusfy/jusfy-lawsuit" }],
          cwd: null
        });
      }
      return jsonResponse({ repositories: [], cwd: null });
    });

    render(<RepositoriesPage />);
    fireEvent.change(await screen.findByLabelText(copy.searchAriaLabel), {
      target: { value: "lawsuit" }
    });
    expect(await screen.findByText("jusfy/jusfy-lawsuit")).toBeInTheDocument();
  });

  it("shows error when catalog fails", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      jsonResponse({ error: "GitHub CLI sem autenticacao." }, 503)
    );

    render(<RepositoriesPage />);

    expect(await screen.findByText("GitHub CLI sem autenticacao.")).toBeInTheDocument();
  });

  it("shows empty state when catalog empty", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse({ repositories: [], cwd: null }));

    render(<RepositoriesPage />);

    expect(await screen.findByText(copy.empty)).toBeInTheDocument();
  });

  it("has no create or edit repository dialog", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      jsonResponse({ repositories: [sampleRepo], cwd: null })
    );

    render(<RepositoriesPage />);

    expect(await screen.findByText("acme/app")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Cadastrar repositório/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("shows search empty state", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("q=")) {
        return jsonResponse({ repositories: [], cwd: null });
      }
      return jsonResponse({ repositories: [sampleRepo], cwd: null });
    });

    render(<RepositoriesPage />);
    fireEvent.change(await screen.findByLabelText(copy.searchAriaLabel), {
      target: { value: "zzzz-none" }
    });
    expect(await screen.findByText(copy.searchEmpty)).toBeInTheDocument();
  });
});
