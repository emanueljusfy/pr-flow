"use client";

import dynamic from "next/dynamic";
import type { Components } from "react-markdown";
import { Skeleton } from "@/components/ui/skeleton";
import { ptBR } from "@/modules/messages/pt-BR";

/**
 * - `basic`: CommonMark + sanitize.
 * - `gfm`: adds tables, task lists and autolinks.
 * - `github`: adds inline HTML (rehype-raw) on top of `gfm`.
 */
export type MarkdownFlavor = "basic" | "gfm" | "github";

export type MarkdownRendererProps = {
  markdown: string;
  components?: Components;
};

type LazyMarkdownProps = MarkdownRendererProps & {
  flavor?: MarkdownFlavor;
};

/** Placeholder with the rhythm of a few prose lines, shown while the parser chunk loads. */
function MarkdownSkeleton() {
  return (
    <div
      className="not-prose space-y-2.5 py-1"
      role="status"
      aria-label={ptBR.markdown.loading}
      data-testid="markdown-skeleton"
    >
      <Skeleton className="h-4 w-2/5" />
      <Skeleton className="h-3.5 w-full" />
      <Skeleton className="h-3.5 w-[92%]" />
      <Skeleton className="h-3.5 w-3/4" />
    </div>
  );
}

// react-markdown and its plugins stay out of every route's first-load JS: each flavor is a
// separate chunk fetched the first time markdown is actually rendered.
const renderers = {
  basic: dynamic(() => import("./markdown-basic"), { loading: MarkdownSkeleton }),
  gfm: dynamic(() => import("./markdown-gfm"), { loading: MarkdownSkeleton }),
  github: dynamic(() => import("./markdown-github"), { loading: MarkdownSkeleton })
} as const;

const preloaders: Record<MarkdownFlavor, () => Promise<unknown>> = {
  basic: () => import("./markdown-basic"),
  gfm: () => import("./markdown-gfm"),
  github: () => import("./markdown-github")
};

/**
 * Starts fetching a flavor's chunk ahead of the first render (e.g. while the content itself
 * is still being fetched), so the skeleton is rarely seen. Safe to call repeatedly.
 */
export function preloadMarkdown(flavor: MarkdownFlavor = "basic"): void {
  void preloaders[flavor]().catch(() => {
    // The render path retries the import and surfaces the failure.
  });
}

/** Sanitized markdown; the only place the app should render markdown from. */
export function LazyMarkdown({ flavor = "basic", markdown, components }: LazyMarkdownProps) {
  const Renderer = renderers[flavor];
  return <Renderer markdown={markdown} components={components} />;
}
