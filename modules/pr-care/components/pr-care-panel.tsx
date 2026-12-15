"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, Play } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Surface } from "@/components/ui/surface";
import { ptBR } from "@/modules/messages/pt-BR";
import type { AiReviewAgentInfo } from "@/modules/pr-ai-review/lib/domain";
import { CARE_INTERVAL_PRESETS, type PrCareConfigDto, type PrCareRoundDto } from "@/modules/pr-care/lib/domain";

const copy = ptBR.prCare;
const BUSY_POLL_MS = 3_000;
const IDLE_POLL_MS = 30_000;

type ConfigPayload = { config: PrCareConfigDto; agents: AiReviewAgentInfo[] };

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
  const [modelText, setModelText] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const [configResponse, roundsResponse] = await Promise.all([
        fetch("/api/prs/care/config", { cache: "no-store" }),
        fetch("/api/prs/care/rounds", { cache: "no-store" })
      ]);
      if (configResponse.ok) {
        setPayload((await configResponse.json()) as ConfigPayload);
      }
      if (roundsResponse.ok) {
        setRounds((await roundsResponse.json()) as PrCareRoundDto[]);
      }
    } catch {
      // Keep what is on screen on a transient error.
    }
  }, []);

  const busy = starting || rounds.some((round) => round.status === "running");

  useEffect(() => {
    const first = window.setTimeout(() => void refresh(), 0);
    const timer = window.setInterval(() => void refresh(), busy ? BUSY_POLL_MS : IDLE_POLL_MS);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [refresh, busy]);

  async function save(patch: Partial<Pick<PrCareConfigDto, "enabled" | "intervalMinutes" | "agentId" | "model">>) {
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
      await refresh();
    } catch {
      toast.error(copy.runFailed);
    } finally {
      setStarting(false);
    }
  }

  const config = payload?.config ?? null;
  const agents = payload?.agents ?? [];

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(280px,0.85fr)]">
      <Surface className="flex flex-col gap-4 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-[var(--app-text-muted)]">
            {config ? (config.enabled ? copy.nextRun(formatWhen(config.nextRunAt)) : copy.off) : ""}
          </p>
          <Button size="sm" onClick={() => void runNow()} disabled={busy || !config}>
            {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Play className="size-4" aria-hidden />}
            {busy ? copy.running : copy.runNow}
          </Button>
        </div>

        {config ? (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <div className="flex items-center gap-2 text-xs text-[var(--app-text)]">
              <Checkbox
                checked={config.enabled}
                onCheckedChange={(checked) => void save({ enabled: checked === true })}
                aria-labelledby="pr-care-enabled-label"
              />
              <span id="pr-care-enabled-label">{copy.enabledLabel}</span>
            </div>
            <div>
              <span className="mb-1 block text-xs text-[var(--app-text-muted)]" id="pr-care-interval-label">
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
                <SelectTrigger aria-labelledby="pr-care-interval-label">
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
            <div>
              <span className="mb-1 block text-xs text-[var(--app-text-muted)]" id="pr-care-agent-label">
                {copy.agentLabel}
              </span>
              <Select
                value={config.agentId}
                onValueChange={(value) => {
                  if (value) {
                    void save({ agentId: value });
                  }
                }}
              >
                <SelectTrigger aria-labelledby="pr-care-agent-label">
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
            <label className="block text-xs text-[var(--app-text-muted)]">
              {copy.modelLabel}
              <Input
                className="mt-1"
                value={modelText ?? config.model}
                onChange={(event) => setModelText(event.target.value)}
                onBlur={() => {
                  const next = (modelText ?? config.model).trim();
                  setModelText(null);
                  if (next && next !== config.model) {
                    void save({ model: next });
                  }
                }}
              />
            </label>
          </div>
        ) : null}

        {config && !config.legacyImported ? (
          <p className="text-xs text-[var(--app-text-muted)]">{copy.legacyPending}</p>
        ) : null}
      </Surface>

      <Surface className="flex max-h-[360px] min-h-[220px] flex-col gap-3 overflow-hidden p-4">
        <h2 className="shrink-0 text-sm font-semibold text-[var(--app-text)]">{copy.roundsTitle}</h2>
        {rounds.length === 0 ? (
          <p className="text-sm text-[var(--app-text-muted)]">{copy.roundsEmpty}</p>
        ) : (
          <ul className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pr-1">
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
      </Surface>
    </div>
  );
}
