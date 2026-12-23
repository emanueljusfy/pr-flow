"use client";

import ReactMarkdown from "react-markdown";
import rehypeRaw from "rehype-raw";
import rehypeSanitize from "rehype-sanitize";
import remarkGfm from "remark-gfm";
import type { MarkdownRendererProps } from "@/components/markdown/lazy-markdown";

/**
 * GFM + inline HTML (e.g. <details> in GitHub comments). rehype-raw parses the HTML and
 * rehype-sanitize (GitHub schema) runs after it, stripping comments, scripts and unsafe
 * attributes. rehype-raw pulls parse5 (~170 kB), so this flavor has its own chunk.
 */
export default function MarkdownGithub({ markdown, components }: MarkdownRendererProps) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      rehypePlugins={[rehypeRaw, rehypeSanitize]}
      components={components}
    >
      {markdown}
    </ReactMarkdown>
  );
}
