"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Surface } from "@/components/ui/surface";
import { ptBR } from "@/modules/messages/pt-BR";
import {
  whiteboardPagesResponseSchema,
  type WhiteboardPageListItem
} from "@/modules/whiteboard/lib/whiteboard-validation";
import { whiteboardPageUrl } from "@/modules/whiteboard/lib/whiteboard-page-link";

export type ArtifactWhiteboardPageCardProps = {
  pageId: string;
  /** Fallback label while pages load or when the page is missing. */
  label?: string;
};

type CardState =
  | { status: "loading" }
  | { status: "ready"; page: WhiteboardPageListItem }
  | { status: "missing" };

const copy = ptBR.artifacts.whiteboardLink;

async function fetchPages(): Promise<WhiteboardPageListItem[]> {
  const response = await fetch("/api/whiteboard/pages", { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`pages ${response.status}`);
  }
  const parsed = whiteboardPagesResponseSchema.safeParse(await response.json());
  if (!parsed.success) {
    throw new Error("invalid pages response");
  }
  return parsed.data.pages;
}

/** Surface card for a `/whiteboard?page=` link inside an artifact (editor or version preview). */
export function ArtifactWhiteboardPageCard({ pageId, label = "" }: ArtifactWhiteboardPageCardProps) {
  const [state, setState] = useState<CardState>({ status: "loading" });
  const href = whiteboardPageUrl(pageId);

  useEffect(() => {
    let cancelled = false;
    setState({ status: "loading" });
    void fetchPages()
      .then((pages) => {
        if (cancelled) {
          return;
        }
        const page = pages.find((entry) => entry.id === pageId);
        setState(page ? { status: "ready", page } : { status: "missing" });
      })
      .catch(() => {
        if (!cancelled) {
          setState({ status: "missing" });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [pageId]);

  if (state.status === "loading") {
    return (
      <Surface
        variant="inset"
        className="my-2 flex items-center gap-3 px-3 py-2"
        data-testid="whiteboard-page-card"
        aria-busy="true"
        aria-label={copy.loading}
      >
        <p className="text-sm text-[var(--app-text-muted)]">{copy.loading}</p>
      </Surface>
    );
  }

  if (state.status === "missing") {
    return (
      <Surface
        variant="inset"
        className="my-2 flex flex-col gap-1 px-3 py-2"
        data-testid="whiteboard-page-card"
        aria-label={copy.missingAriaLabel}
      >
        <p className="text-sm font-medium text-[var(--app-text)]">{copy.missingTitle}</p>
        <p className="text-xs text-[var(--app-text-muted)]">{copy.missingBody}</p>
        {label ? <p className="text-xs text-[var(--app-text-muted)]">{label}</p> : null}
        <Link href={href} className="text-sm text-[var(--app-link)] underline-offset-2 hover:underline">
          {copy.open}
        </Link>
      </Surface>
    );
  }

  const { page } = state;
  return (
    <Surface
      variant="inset"
      className="my-2 flex flex-wrap items-center justify-between gap-2 px-3 py-2"
      data-testid="whiteboard-page-card"
      aria-label={copy.ariaLabel(page.name)}
    >
      <div className="min-w-0">
        <p className="truncate text-sm font-medium text-[var(--app-text)]">{page.name}</p>
        <p className="text-xs text-[var(--app-text-muted)]">{copy.shapeCount(page.shapeCount)}</p>
      </div>
      <Link
        href={page.url}
        className="shrink-0 text-sm text-[var(--app-link)] underline-offset-2 hover:underline"
        data-testid="whiteboard-page-card-open"
      >
        {copy.open}
      </Link>
    </Surface>
  );
}
