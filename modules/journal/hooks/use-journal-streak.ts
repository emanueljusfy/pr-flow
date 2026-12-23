"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { JournalStreakSnapshot } from "@/modules/journal/lib/journal-streak";
import { ptBR } from "@/modules/messages/pt-BR";

/** `initialData`: snapshot read on the server; when present the fetch on mount is skipped. */
export function useJournalStreak(initialData: JournalStreakSnapshot | null = null) {
  const [data, setData] = useState<JournalStreakSnapshot | null>(initialData);
  const [isLoading, setIsLoading] = useState(initialData === null);
  const seededRef = useRef(initialData !== null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/journal/streak");
      if (!response.ok) {
        throw new Error(ptBR.journalStreak.loadFailed);
      }
      const payload = (await response.json()) as JournalStreakSnapshot;
      setData(payload);
    } catch {
      setData(null);
      setError(ptBR.journalStreak.loadFailed);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (seededRef.current) {
      return;
    }
    void refresh();
  }, [refresh]);

  return { data, isLoading, error, refresh };
}
