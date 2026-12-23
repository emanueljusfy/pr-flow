"use client";

import ReactMarkdown from "react-markdown";
import rehypeSanitize from "rehype-sanitize";
import type { MarkdownRendererProps } from "@/components/markdown/lazy-markdown";

/** CommonMark + sanitize. Loaded on demand through `LazyMarkdown`; do not import statically. */
export default function MarkdownBasic({ markdown, components }: MarkdownRendererProps) {
  return (
    <ReactMarkdown rehypePlugins={[rehypeSanitize]} components={components}>
      {markdown}
    </ReactMarkdown>
  );
}
