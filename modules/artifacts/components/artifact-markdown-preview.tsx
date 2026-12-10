"use client";

import type { Components } from "react-markdown";
import ReactMarkdown from "react-markdown";
import rehypeSanitize from "rehype-sanitize";
import remarkGfm from "remark-gfm";
import { ArtifactWhiteboardPageCard } from "@/modules/artifacts/components/artifact-whiteboard-page-card";
import { parseWhiteboardPageHref } from "@/modules/whiteboard/lib/whiteboard-page-link";

function whiteboardPreviewComponents(): Components {
  return {
    a: ({ href, children }) => {
      const pageId = href ? parseWhiteboardPageHref(href) : null;
      if (pageId) {
        const label = typeof children === "string" ? children : Array.isArray(children) ? children.join("") : "";
        return <ArtifactWhiteboardPageCard pageId={pageId} label={String(label)} />;
      }
      return (
        <a href={href} className="text-[var(--app-link)] underline-offset-2 hover:underline">
          {children}
        </a>
      );
    }
  };
}

/** GFM Markdown for version preview; whiteboard page links render as cards. */
export function ArtifactMarkdownPreview({ markdown }: { markdown: string }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      rehypePlugins={[rehypeSanitize]}
      components={whiteboardPreviewComponents()}
    >
      {markdown}
    </ReactMarkdown>
  );
}
