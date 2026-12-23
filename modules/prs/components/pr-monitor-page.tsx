"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { StaleDataBanner } from "@/components/stale-data-banner";
import { Button } from "@/components/ui/button";
import { useNow } from "@/hooks/use-now";
import { ptBR } from "@/modules/messages/pt-BR";
import { isPrMonitorWithData } from "@/modules/app/lib/sync-data-helpers";
import { usePendingReviewCount } from "@/modules/notifications/hooks/use-pending-review-count";
import { summarizePrMonitorChanges } from "@/modules/notifications/lib/pr-alert-events";
import { PrCard } from "@/modules/prs/components/pr-card";
import { PrHistoryPanel } from "@/modules/prs/components/pr-history-panel";
import { PrInsightsPanel } from "@/modules/prs/components/pr-insights-panel";
import { PrMonitorSkeleton } from "@/modules/prs/components/pr-monitor-skeleton";
import { PrSearchBar } from "@/modules/prs/components/pr-search-bar";
import { PrStackGroup } from "@/modules/prs/components/pr-stack-group";
import { PrViewModeToggle } from "@/modules/prs/components/pr-view-mode-toggle";
import type { MonitoredPr, PrApiResponse } from "@/modules/prs/lib/domain";
import { groupPrsIntoStacks } from "@/modules/prs/lib/core/pr-stacks";
import { filterPrsBySearch } from "@/modules/prs/lib/pr-search";
import { buildPrInsights } from "@/modules/prs/lib/pr-metrics";
import { usePrMonitorSync } from "@/modules/prs/hooks/use-pr-monitor-sync";
import { loadPrMonitorLastSync } from "@/modules/prs/lib/pr-monitor-cache";
import {
  DEFAULT_PR_VIEW_MODE,
  loadPrViewMode,
  savePrViewMode,
  type PrViewMode
} from "@/modules/prs/lib/pr-view-mode-storage";
import { cn } from "@/lib/utils";

interface Props {
  slackConfigured?: boolean;
  /** Monitor snapshot read on the server; when absent the hook fetches after mount. */
  initialResponse?: PrApiResponse | null;
}

function parseDate(iso: string): Date | undefined {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

export function PrMonitorPage({ slackConfigured = false, initialResponse = null }: Props) {
  const { response, loading, isFetching, refresh } = usePrMonitorSync(initialResponse);
  const now = useNow();
  const pendingReviewCount = usePendingReviewCount();
  const [changeAlert, setChangeAlert] = useState<string[] | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [viewMode, setViewMode] = useState<PrViewMode>(DEFAULT_PR_VIEW_MODE);
  const [selectedPr, setSelectedPr] = useState<MonitoredPr | null>(null);
  const lastOkDataRef = useRef<MonitoredPr[] | null>(null);

  useEffect(() => {
    const cached = loadPrMonitorLastSync();
    lastOkDataRef.current = cached?.data ?? null;
    setViewMode(loadPrViewMode());
  }, []);

  const changeViewMode = (mode: PrViewMode) => {
    setViewMode(mode);
    savePrViewMode(mode);
  };

  useEffect(() => {
    if (response?.status !== "ok") {
      return;
    }
    const previous = lastOkDataRef.current;
    if (previous !== null) {
      const changes = summarizePrMonitorChanges(previous, response.data);
      if (changes.length > 0) {
        setChangeAlert(changes);
      }
    }
    lastOkDataRef.current = response.data;
  }, [response]);

  const hasData = isPrMonitorWithData(response);
  const okData = hasData ? response.data : [];
  const filteredPrs = filterPrsBySearch(okData, searchQuery);
  const prEntries = groupPrsIntoStacks(filteredPrs);
  const cardVariant = viewMode === "compact" ? "compact" : "card";
  const selectedStillVisible = selectedPr
    ? okData.some((pr) => pr.id === selectedPr.id)
    : false;
  const historyPr = selectedStillVisible
    ? (okData.find((pr) => pr.id === selectedPr!.id) ?? selectedPr)
    : null;

  const renderPr = (pr: MonitoredPr) => (
    <PrCard
      key={pr.id}
      allOpenPrs={okData}
      onSelect={() => setSelectedPr(pr)}
      pr={pr}
      selected={selectedPr?.id === pr.id}
      slackConfigured={slackConfigured}
      variant={cardVariant}
    />
  );
  const insights = buildPrInsights({
    openPrs: okData,
    pendingReviewCount,
    // Until the clock is available (server render + hydration), anchor on the snapshot
    // time so both renders compute the same averages.
    now: now ?? (hasData ? parseDate(response.fetchedAt) : undefined)
  });

  if (loading && response === null) {
    return (
      <div role="status" aria-busy="true" aria-label={ptBR.loadingStates.prMonitor}>
        <PrMonitorSkeleton />
      </div>
    );
  }

  return (
    <div aria-busy={isFetching}>
      {response?.status === "stale" ? (
        <StaleDataBanner
          message={response.message}
          fetchedAt={response.fetchedAt}
          onRetry={() => void refresh()}
          isRetrying={isFetching}
        />
      ) : null}

      {changeAlert !== null && (
        <section className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="change-alert-title">
          <section className="modal-panel panel">
            <h2 id="change-alert-title">Mudancas detectadas na sincronizacao</h2>
            <p className="muted small">Resumo das alteracoes encontradas no ultimo ciclo:</p>
            <ul className="modal-list">
              {changeAlert.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
            <button className="button" onClick={() => setChangeAlert(null)} type="button">
              Fechar alerta
            </button>
          </section>
        </section>
      )}

      {!hasData ? (
        <section className="alerts">
          {response?.status === "unauthenticated" && (
            <section className="alert">
              <h2>GitHub CLI sem autenticacao</h2>
              <p>
                Defina <code>GH_TOKEN</code> no <code>.env</code> (recomendado no Docker) ou execute{" "}
                <code>gh auth login</code> no terminal e tente novamente.
              </p>
              <div className="mt-8">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isFetching}
                  onClick={() => void refresh()}
                >
                  {isFetching ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
                  {isFetching ? "Sincronizando…" : "Tentar novamente"}
                </Button>
              </div>
            </section>
          )}

          {response?.status === "error" && (
            <section className="alert error">
              <h2>Falha na atualizacao</h2>
              <p>{response.message}</p>
              <div className="mt-8">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isFetching}
                  onClick={() => void refresh()}
                >
                  {isFetching ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
                  {isFetching ? "Sincronizando…" : "Tentar novamente"}
                </Button>
              </div>
            </section>
          )}
        </section>
      ) : null}

      {hasData ? (
        <section className="list-section">
          <PrInsightsPanel insights={insights} />

          <div className="pr-monitor-split">
            <div className="pr-monitor-split__main min-w-0 space-y-4">
              <section className="panel status-row flex flex-wrap items-center justify-between gap-3">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isFetching}
                  onClick={() => void refresh()}
                  aria-label={isFetching ? "Sincronizando monitor de PRs" : "Atualizar monitor de PRs"}
                >
                  {isFetching ? (
                    <Loader2 className="size-4 animate-spin" aria-hidden />
                  ) : (
                    <RefreshCw className="size-4" aria-hidden />
                  )}
                  {isFetching ? "Sincronizando…" : "Atualizar"}
                </Button>
                <div className="flex flex-wrap items-center gap-3">
                  <PrViewModeToggle onChange={changeViewMode} value={viewMode} />
                  <PrSearchBar onDebouncedChange={setSearchQuery} />
                </div>
              </section>

              <section
                className={cn(
                  viewMode === "compact" ? "pr-compact-list" : "cards-grid",
                  "transition-opacity duration-200",
                  isFetching && "pointer-events-none opacity-60"
                )}
              >
                {okData.length === 0 ? (
                  <section className="panel pr-card">
                    <p className="small muted">Nenhuma PR aberta encontrada.</p>
                  </section>
                ) : filteredPrs.length === 0 ? (
                  <section className="panel pr-card">
                    <p className="small muted">Nenhuma PR corresponde a busca.</p>
                  </section>
                ) : (
                  prEntries.map((entry) =>
                    entry.kind === "single" ? (
                      renderPr(entry.pr)
                    ) : (
                      <PrStackGroup
                        key={`stack-${entry.id}`}
                        baseRefName={entry.baseRefName}
                        nodes={entry.nodes}
                        renderPr={renderPr}
                        repository={entry.repository}
                        variant={cardVariant}
                      />
                    )
                  )
                )}
              </section>
            </div>

            <div className="pr-monitor-split__history">
              <PrHistoryPanel onClose={() => setSelectedPr(null)} pr={historyPr} />
            </div>
          </div>
        </section>
      ) : null}
    </div>
  );
}
