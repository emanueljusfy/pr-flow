"use client";

import { useCallback, useEffect, useState } from "react";
import type { PrAiReviewRunDto } from "@/modules/pr-ai-review/lib/domain";
import { AI_REVIEW_LOGS_POLL_MS } from "@/modules/pr-ai-review/lib/domain";
import { hasRunningAiReviewRun } from "@/modules/pr-ai-review/lib/ai-review-ui";

export const AI_REVIEW_IDLE_POLL_MS = 30_000;
export const AI_REVIEW_RUNS_LIMIT = 200;

/** Recent AI review runs for the queue page; polls faster while something is running. */
export function useAiReviewRuns(): {
  runs: PrAiReviewRunDto[];
  /** True while a run is in the DB or the UI just kicked one off. */
  busy: boolean;
  refresh: () => Promise<void>;
  markRunning: () => void;
  /** Drop the optimistic busy flag when start failed or returned nothing to review. */
  clearExpectRunning: () => void;
} {
  const [runs, setRuns] = useState<PrAiReviewRunDto[]>([]);
  const [expectRunning, setExpectRunning] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const response = await fetch(`/api/prs/ai-review/runs?limit=${AI_REVIEW_RUNS_LIMIT}`, { cache: "no-store" });
      if (!response.ok) {
        return;
      }
      const next = (await response.json()) as PrAiReviewRunDto[];
      setRuns(next);
      if (hasRunningAiReviewRun(next)) {
        setExpectRunning(false);
      }
    } catch {
      // Keep the last list on transient errors.
    }
  }, []);

  const busy = hasRunningAiReviewRun(runs) || expectRunning;

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), busy ? AI_REVIEW_LOGS_POLL_MS : AI_REVIEW_IDLE_POLL_MS);
    return () => window.clearInterval(timer);
  }, [refresh, busy]);

  const markRunning = useCallback(() => setExpectRunning(true), []);
  const clearExpectRunning = useCallback(() => setExpectRunning(false), []);

  return { runs, busy, refresh, markRunning, clearExpectRunning };
}
