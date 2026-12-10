import { describe, expect, it } from "vitest";
import {
  createArtifactMarkdownConverter,
  exportMarkdown,
  loadMarkdown
} from "@/modules/artifacts/components/artifact-editor-schema";
import { parseWhiteboardPageHref, whiteboardPageUrl } from "@/modules/whiteboard/lib/whiteboard-page-link";

describe("whiteboard page link helpers", () => {
  it("only matches whiteboard page query links", () => {
    const cases: Array<{ href: string; expected: string | null }> = [
      { href: "/whiteboard", expected: null },
      { href: "/artifacts/x", expected: null },
      { href: "/whiteboard?page=page:abc", expected: "page:abc" },
      { href: "http://localhost:3847/whiteboard?page=page%3Axyz", expected: "page:xyz" }
    ];
    for (const { href, expected } of cases) {
      expect(parseWhiteboardPageHref(href), href).toBe(expected);
    }
  });

  it("round-trips whiteboard page markdown link", () => {
    const pageId = "page:abc";
    const markdown = `[Arquitetura](${whiteboardPageUrl(pageId)})\n\ntexto\n`;
    const editor = createArtifactMarkdownConverter();
    loadMarkdown(editor, markdown);
    const types = editor.document.map((block) => block.type);
    expect(types).toContain("whiteboardPageLink");
    const exported = exportMarkdown(editor);
    expect(exported).toContain(`[Arquitetura](${whiteboardPageUrl(pageId)})`);
    expect(parseWhiteboardPageHref(whiteboardPageUrl(pageId))).toBe(pageId);
  });
});
