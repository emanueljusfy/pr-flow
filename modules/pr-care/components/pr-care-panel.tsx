"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, History, Loader2, Play } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Surface } from "@/components/ui/surface";
import { ptBR } from "@/modules/messages/pt-BR";
import type { AiReviewAgentInfo } from "@/modules/pr-ai-review/lib/domain";
import {
  PrCareFlowLegendButton,
  PrCareFlowLegendSheet
} from "@/modules/pr-care/components/pr-care-flow-legend";
import {
  CARE_AGENT_CONCURRENCY_PRESETS,
  CARE_INTERVAL_PRESETS,
  CARE_ROUNDS_PAGE_SIZE,
  careModelsForAgent,
  defaultCareModelForAgent,
  type PrCareConfigDto,
  type PrCareRoundDto
} from "@/modules/pr-care/lib/domain";

const copy = ptBR.prCare;
const BUSY_POLL_MS = 3_000;
const IDLE_POLL_MS = 30_000;

type ConfigPayload = { config: PrCareConfigDto; agents: AiReviewAgentInfo[] };

type RoundsPayload = {
  rounds: PrCareRoundDto[];
  total: number;
  page: number;
  pageSize: number;
  hasRunning: boolean;
};

function formatWhen(iso: string): string {
  return new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function duration(round: PrCareRoundDto): string {
  if (!round.finishedAt) {
    return "";
  }
  const seconds = Math.round((new Date(round.finishedAt).getTime() - new Date(round.startedAt).getTime()) / 1000);
  return seconds >= 60 ? `${Math.floor(seconds / 60)} min ${seconds % 60}s` : `${seconds}s`;
}

export function PrCarePanel() {
  const [payload, setPayload] = useState<ConfigPayload | null>(null);
  const [rounds, setRounds] = useState<PrCareRoundDto[]>([]);
  const [roundsTotal, setRoundsTotal] = useState(0);
  const [roundsPage, setRoundsPage] = useState(1);
  const [hasRunning, setHasRunning] = useState(false);
  const [starting, setStarting] = useState(false);
  const [roundsOpen, setRoundsOpen] = useState(false);
  const [legendOpen, setLegendOpen] = useState(false);

  const refresh = useCallback(async (page = roundsPage) => {
    try {
      const roundsUrl = `/api/prs/care/rounds?page=${page}&limit=${CARE_ROUNDS_PAGE_SIZE}`;
      const [configResponse, roundsResponse] = await Promise.all([
        fetch("/api/prs/care/config", { cache: "no-store" }),
        fetch(roundsUrl, { cache: "no-store" })
      ]);
      if (configResponse.ok) {
        setPayload((await configResponse.json()) as ConfigPayload);
      }
      if (roundsResponse.ok) {
        const body = (await roundsResponse.json()) as RoundsPayload;
        setRounds(body.rounds);
        setRoundsTotal(body.total);
        setRoundsPage(body.page);
        setHasRunning(body.hasRunning);
      }
    } catch {
      // Keep what is on screen on a transient error.
    }
  }, [roundsPage]);

  const busy = starting || hasRunning;

  useEffect(() => {
    const first = window.setTimeout(() => void refresh(), 0);
    const timer = window.setInterval(() => void refresh(), busy ? BUSY_POLL_MS : IDLE_POLL_MS);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [refresh, busy]);

  async function save(
    patch: Partial<Pick<PrCareConfigDto, "enabled" | "intervalMinutes" | "agentConcurrency" | "agentId" | "model">>
  ) {
    try {
      const response = await fetch("/api/prs/care/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch)
      });
      const body = (await response.json().catch(() => ({}))) as ConfigPayload & { error?: string };
      if (!response.ok) {
        toast.error(body.error ?? copy.saveFailed);
        return;
      }
      setPayload(body);
    } catch {
      toast.error(copy.saveFailed);
    }
  }

  async function runNow() {
    setStarting(true);
    try {
      const response = await fetch("/api/prs/care/run", { method: "POST" });
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      if (response.ok) {
        toast.success(copy.started);
      } else {
        toast.error(body.error ?? copy.runFailed);
      }
      await refresh(1);
    } catch {
      toast.error(copy.runFailed);
    } finally {
      setStarting(false);
    }
  }

  function openRounds() {
    setRoundsPage(1);
    setRoundsOpen(true);
    void refresh(1);
  }

  function goToRoundsPage(nextPage: number) {
    setRoundsPage(nextPage);
    void refresh(nextPage);
  }

  const config = payload?.config ?? null;
  const agents = payload?.agents ?? [];
  const modelOptions = (() => {
    if (!config) {
      return [];
    }
    const presets = careModelsForAgent(config.agentId);
    if (presets.some((option) => option.id === config.model)) {
      return presets;
    }
    return [{ id: config.model, label: config.model }, ...presets];
  })();
  const pageSize = CARE_ROUNDS_PAGE_SIZE;
  const totalPages = Math.max(1, Math.ceil(roundsTotal / pageSize));
  const pageFrom = roundsTotal === 0 ? 0 : (roundsPage - 1) * pageSize + 1;
  const pageTo = Math.min(roundsPage * pageSize, roundsTotal);
  const canPrev = roundsPage > 1;
  const canNext = roundsPage < totalPages;

  return (
    <>
      <Surface className="mb-3 flex shrink-0 flex-col gap-3 p-3" data-testid="pr-care-toolbar">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <p className="text-xs text-[var(--app-text-muted)]">
            {config ? (config.enabled ? copy.nextRun(formatWhen(config.nextRunAt)) : copy.off) : ""}
          </p>

          {config ? (
            <>
              <div className="flex items-center gap-2 text-xs text-[var(--app-text)]">
                <Checkbox
                  checked={config.enabled}
                  onCheckedChange={(checked) => void save({ enabled: checked === true })}
                  aria-labelledby="pr-care-enabled-label"
                />
                <span id="pr-care-enabled-label">{copy.enabledLabel}</span>
              </div>

              <div className="flex min-w-[7.5rem] items-center gap-2">
                <span className="shrink-0 text-xs text-[var(--app-text-muted)]" id="pr-care-interval-label">
                  {copy.intervalLabel}
                </span>
                <Select
                  value={String(config.intervalMinutes)}
                  onValueChange={(value) => {
                    if (value) {
                      void save({ intervalMinutes: Number(value) });
                    }
                  }}
                >
                  <SelectTrigger className="w-[6.5rem]" aria-labelledby="pr-care-interval-label">
                    <SelectValue>{copy.intervalOption(config.intervalMinutes)}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {CARE_INTERVAL_PRESETS.map((minutes) => (
                      <SelectItem key={minutes} value={String(minutes)}>
                        {copy.intervalOption(minutes)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="flex min-w-[8rem] items-center gap-2">
                <span className="shrink-0 text-xs text-[var(--app-text-muted)]" id="pr-care-concurrency-label">
                  {copy.concurrencyLabel}
                </span>
                <Select
                  value={String(config.agentConcurrency)}
                  onValueChange={(value) => {
                    if (value) {
                      void save({ agentConcurrency: Number(value) });
                    }
                  }}
                >
                  <SelectTrigger className="w-[8.5rem]" aria-labelledby="pr-care-concurrency-label">
                    <SelectValue>{copy.concurrencyOption(config.agentConcurrency)}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {CARE_AGENT_CONCURRENCY_PRESETS.map((count) => (
                      <SelectItem key={count} value={String(count)}>
                        {copy.concurrencyOption(count)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="flex min-w-[8rem] items-center gap-2">
                <span className="shrink-0 text-xs text-[var(--app-text-muted)]" id="pr-care-agent-label">
                  {copy.agentLabel}
                </span>
                <Select
                  value={config.agentId}
                  onValueChange={(value) => {
                    if (value) {
                      const nextModel = defaultCareModelForAgent(value, config.model);
                      void save({ agentId: value, model: nextModel });
                    }
                  }}
                >
                  <SelectTrigger className="w-[7.5rem]" aria-labelledby="pr-care-agent-label">
                    <SelectValue>{agents.find((agent) => agent.id === config.agentId)?.label ?? config.agentId}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {agents.map((agent) => (
                      <SelectItem key={agent.id} value={agent.id} disabled={!agent.installed}>
                        {agent.label}
                        {!agent.installed ? ` (${copy.agentNotInstalled})` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="flex min-w-[11rem] items-center gap-2">
                <span className="shrink-0 text-xs text-[var(--app-text-muted)]" id="pr-care-model-label">
                  {copy.modelLabel}
                </span>
                <Select
                  value={config.model}
                  onValueChange={(value) => {
                    if (value && value !== config.model) {
                      void save({ model: value });
                    }
                  }}
                >
                  <SelectTrigger className="w-[12.5rem]" aria-labelledby="pr-care-model-label">
                    <SelectValue>
                      {modelOptions.find((option) => option.id === config.model)?.label ?? config.model}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {modelOptions.map((option) => (
                      <SelectItem key={option.id} value={option.id}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </>
          ) : null}

          <div className="ml-auto flex flex-wrap items-center gap-2">
            <PrCareFlowLegendButton open={legendOpen} onClick={() => setLegendOpen(true)} />
            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-expanded={roundsOpen}
              aria-controls="pr-care-rounds-sheet"
              onClick={openRounds}
            >
              <History className="size-4" aria-hidden />
              {copy.roundsTitle}
            </Button>
            <Button size="sm" onClick={() => void runNow()} disabled={busy || !config}>
              {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Play className="size-4" aria-hidden />}
              {busy ? copy.running : copy.runNow}
            </Button>
          </div>
        </div>

        {config && !config.legacyImported ? (
          <p className="text-xs text-[var(--app-text-muted)]">{copy.legacyPending}</p>
        ) : null}
      </Surface>

      <PrCareFlowLegendSheet open={legendOpen} onOpenChange={setLegendOpen} />

      <Sheet open={roundsOpen} onOpenChange={setRoundsOpen}>
        <SheetContent
          id="pr-care-rounds-sheet"
          side="right"
          className="flex w-full flex-col gap-0 data-[side=right]:sm:max-w-md"
        >
          <SheetHeader className="border-b border-[var(--app-border)] pr-12">
            <SheetTitle className="font-semibold">{copy.roundsTitle}</SheetTitle>
            <SheetDescription className="text-xs">{copy.roundsSheetDescription}</SheetDescription>
          </SheetHeader>
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-4">
            {rounds.length === 0 ? (
              <p className="text-sm text-[var(--app-text-muted)]">{copy.roundsEmpty}</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {rounds.map((round) => (
                  <li key={round.id} className="text-sm text-[var(--app-text)]">
                    <details>
                      <summary className="cursor-pointer">
                        <span className="font-medium">{formatWhen(round.startedAt)}</span>
                        {" · "}
                        {copy.trigger[round.trigger]}
                        {" · "}
                        <span className={round.status === "failed" ? "text-destructive" : undefined}>
                          {copy.status[round.status]}
                        </span>
                        {duration(round) ? ` · ${duration(round)}` : ""}
                        {round.summary ? <span className="text-[var(--app-text-muted)]"> · {round.summary}</span> : null}
                      </summary>
                      <pre
                        aria-label={copy.showLog}
                        className="mt-2 whitespace-pre-wrap break-words font-mono text-xs text-[var(--app-text-muted)]"
                      >
                        {round.log || "—"}
                      </pre>
                    </details>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {roundsTotal > 0 ? (
            <div className="flex shrink-0 items-center justify-between gap-2 border-t border-[var(--app-border)] p-3">
              <p className="text-xs text-[var(--app-text-muted)]" data-testid="pr-care-rounds-page">
                {copy.roundsPage(pageFrom, pageTo, roundsTotal)}
              </p>
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={!canPrev}
                  aria-label={copy.roundsPrev}
                  onClick={() => goToRoundsPage(roundsPage - 1)}
                >
                  <ChevronLeft className="size-4" aria-hidden />
                  {copy.roundsPrev}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={!canNext}
                  aria-label={copy.roundsNext}
                  onClick={() => goToRoundsPage(roundsPage + 1)}
                >
                  {copy.roundsNext}
                  <ChevronRight className="size-4" aria-hidden />
                </Button>
              </div>
            </div>
          ) : null}
        </SheetContent>
      </Sheet>
    </>
  );
}
