"use client";

import type { Components } from "react-markdown";
import { LazyMarkdown } from "@/components/markdown/lazy-markdown";
import { cn } from "@/lib/utils";

type Props = {
  markdown: string;
  className?: string;
};

const markdownComponents: Components = {
  a: ({ href, children, node: _node, ...props }) => (
    <a href={href} target="_blank" rel="noopener noreferrer" {...props}>
      {children}
    </a>
  )
};

/**
 * Renders a GitHub comment body (markdown + inline HTML such as <details>).
 * The `github` flavor parses the HTML with rehype-raw and sanitizes it afterwards
 * (GitHub schema), stripping HTML comments, scripts and unsafe attributes.
 */
export function PrHistoryDetailMarkdown({ markdown, className }: Props) {
  return (
    <div className={cn("pr-history-markdown", className)} data-testid="pr-history-detail-markdown">
      <LazyMarkdown flavor="github" markdown={markdown} components={markdownComponents} />
    </div>
  );
}
