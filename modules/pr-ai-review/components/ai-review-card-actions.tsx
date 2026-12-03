"use client";

import { useState } from "react";
import { Bot, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { ptBR } from "@/modules/messages/pt-BR";
import {
  AI_REVIEW_BADGE_CLASS,
  aiReviewBadgeFor,
  type AiReviewBadge
} from "@/modules/pr-ai-review/lib/ai-review-ui";
import type { PrAiReviewRunDto } from "@/modules/pr-ai-review/lib/domain";
import { cn } from "@/lib/utils";

const copy = ptBR.aiReview;

type UseAiReviewActionsArgs = {
  prUrl: string;
  label: string;
  headSha: string | undefined;
  runs: PrAiReviewRunDto[];
  /** True when any AI review is running (one at a time, app-wide). */
  busy: boolean;
  onRunStarted: () => void;
  onRunStartFailed?: () => void;
};

export function useAiReviewActions({
  prUrl,
  label,
  headSha,
  runs,
  busy,
  onRunStarted,
  onRunStartFailed
}: UseAiReviewActionsArgs) {
  const [starting, setStarting] = useState(false);
  const liveBadge = aiReviewBadgeFor(runs, prUrl, headSha);
  // Context menu closes on click — keep a running pill on the card while the POST is in flight.
  const badge: AiReviewBadge =
    starting && liveBadge.kind !== "running"
      ? { kind: "running", label: copy.badgeRunning, detail: null }
      : liveBadge;
  const canStart = liveBadge.kind !== "running" && !busy && !starting;

  async function start() {
    if (!canStart) {
      return;
    }
    setStarting(true);
    onRunStarted();
    try {
      const response = await fetch("/api/prs/ai-review/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prUrl })
      });
      const body = (await response.json()) as { prUrls?: string[]; error?: string };
      if (!response.ok) {
        onRunStartFailed?.();
        toast.error(body.error ?? copy.runFailed);
        return;
      }
      toast(copy.alertStarted(label), { description: copy.alertStartedBody });
      onRunStarted();
    } catch {
      onRunStartFailed?.();
      toast.error(copy.runFailed);
    } finally {
      setStarting(false);
    }
  }

  return { badge, starting, canStart, start };
}

type AiReviewBadgeButtonProps = {
  badge: AiReviewBadge;
  label: string;
  onOpenLogs: () => void;
};

/** The AI status pill; clicking it opens the run logs. Renders nothing when the PR has no AI review. */
export function AiReviewBadgeButton({ badge, label, onOpenLogs }: AiReviewBadgeButtonProps) {
  if (badge.kind === "none" || !badge.label) {
    return null;
  }
  return (
    <button
      type="button"
      className={cn("review-queue-card__ai-badge", AI_REVIEW_BADGE_CLASS[badge.kind])}
      data-testid="ai-review-badge"
      aria-label={copy.badgeLogsAria(badge.label, label)}
      title={badge.detail ?? copy.logsAria(label)}
      onClick={(event) => {
        event.stopPropagation();
        onOpenLogs();
      }}
    >
      {badge.kind === "running" ? (
        <Loader2 className="size-3 animate-spin" aria-hidden />
      ) : (
        <Bot className="size-3" aria-hidden />
      )}
      {badge.label}
    </button>
  );
}
