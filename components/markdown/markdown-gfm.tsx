"use client";

import ReactMarkdown from "react-markdown";
import rehypeSanitize from "rehype-sanitize";
import remarkGfm from "remark-gfm";
import type { MarkdownRendererProps } from "@/components/markdown/lazy-markdown";

/** GFM (tables, task lists, autolinks) + sanitize. Loaded on demand through `LazyMarkdown`. */
export default function MarkdownGfm({ markdown, components }: MarkdownRendererProps) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      rehypePlugins={[rehypeSanitize]}
      components={components}
    >
      {markdown}
    </ReactMarkdown>
  );
}
