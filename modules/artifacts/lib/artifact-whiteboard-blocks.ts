import { parseWhiteboardPageHref, whiteboardPageUrl } from "@/modules/whiteboard/lib/whiteboard-page-link";

/** Loose block shape used when promoting/demoting whiteboard page links around Markdown I/O. */
export type MarkdownIoBlock = {
  id?: string;
  type: string;
  props?: Record<string, unknown>;
  content?: unknown;
  children?: MarkdownIoBlock[];
};

type InlineNode = {
  type?: string;
  href?: string;
  text?: string;
  content?: InlineNode[];
  styles?: Record<string, unknown>;
};

function linkLabel(link: InlineNode): string {
  if (!Array.isArray(link.content)) {
    return "";
  }
  return link.content.map((part) => (typeof part.text === "string" ? part.text : "")).join("");
}

/** True when the paragraph is only a single whiteboard page link (optional surrounding whitespace text). */
export function isSoleWhiteboardPageLinkParagraph(block: MarkdownIoBlock): boolean {
  if (block.type !== "paragraph" || !Array.isArray(block.content)) {
    return false;
  }
  const nodes = block.content as InlineNode[];
  const meaningful = nodes.filter((node) => {
    if (node.type === "link") {
      return true;
    }
    if (node.type === "text") {
      return (node.text ?? "").trim().length > 0;
    }
    return true;
  });
  if (meaningful.length !== 1 || meaningful[0]?.type !== "link") {
    return false;
  }
  return parseWhiteboardPageHref(meaningful[0].href ?? "") !== null;
}

/** Turns sole-link whiteboard paragraphs into `whiteboardPageLink` blocks for the card UI. */
export function promoteWhiteboardPageLinks(blocks: MarkdownIoBlock[]): MarkdownIoBlock[] {
  return blocks.map((block) => {
    if (!isSoleWhiteboardPageLinkParagraph(block)) {
      return block;
    }
    const nodes = block.content as InlineNode[];
    const link = nodes.find((node) => node.type === "link");
    const pageId = parseWhiteboardPageHref(link?.href ?? "");
    if (!pageId || !link) {
      return block;
    }
    return {
      id: block.id,
      type: "whiteboardPageLink",
      props: { pageId, label: linkLabel(link) },
      content: undefined,
      children: []
    };
  });
}

/** Turns `whiteboardPageLink` blocks back into Markdown-friendly paragraphs before export. */
export function demoteWhiteboardPageLinks(blocks: MarkdownIoBlock[]): MarkdownIoBlock[] {
  return blocks.map((block) => {
    if (block.type !== "whiteboardPageLink") {
      return block;
    }
    const pageId = typeof block.props?.pageId === "string" ? block.props.pageId : "";
    const label =
      typeof block.props?.label === "string" && block.props.label.length > 0 ? block.props.label : pageId;
    return {
      id: block.id,
      type: "paragraph",
      props: {
        backgroundColor: "default",
        textColor: "default",
        textAlignment: "left"
      },
      content: [
        {
          type: "link",
          href: whiteboardPageUrl(pageId),
          content: [{ type: "text", text: label, styles: {} }]
        }
      ],
      children: []
    };
  });
}
