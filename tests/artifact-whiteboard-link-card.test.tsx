import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ArtifactWhiteboardPageCard } from "@/modules/artifacts/components/artifact-whiteboard-page-card";
import { ptBR } from "@/modules/messages/pt-BR";
import { whiteboardPageUrl } from "@/modules/whiteboard/lib/whiteboard-page-link";

const copy = ptBR.artifacts.whiteboardLink;

describe("artifact whiteboard page card", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders card with name shape count and open href", async () => {
    const pageId = "page:one";
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          pages: [{ id: pageId, name: "Arquitetura", shapeCount: 3, url: whiteboardPageUrl(pageId) }]
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    render(<ArtifactWhiteboardPageCard pageId={pageId} label="Arquitetura" />);

    await waitFor(() => expect(screen.getByText("Arquitetura")).toBeInTheDocument());
    expect(screen.getByText(copy.shapeCount(3))).toBeInTheDocument();
    const open = screen.getByTestId("whiteboard-page-card-open");
    expect(open).toHaveAttribute("href", whiteboardPageUrl(pageId));
    expect(open).toHaveTextContent(copy.open);
  });

  it("missing page shows absent state", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ pages: [{ id: "page:other", name: "Outra", shapeCount: 0, url: "/whiteboard?page=page%3Aother" }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      })
    );

    render(<ArtifactWhiteboardPageCard pageId="page:missing" label="Sumiu" />);

    await waitFor(() => expect(screen.getByText(copy.missingTitle)).toBeInTheDocument());
    expect(screen.getByText(copy.missingBody)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: copy.open })).toHaveAttribute(
      "href",
      whiteboardPageUrl("page:missing")
    );
  });
});
