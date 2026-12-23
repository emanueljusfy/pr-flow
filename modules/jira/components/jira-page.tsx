"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { LayoutGrid, Ticket } from "lucide-react";
import { toast } from "sonner";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue
} from "@/components/ui/select";
import { StaleDataBanner } from "@/components/stale-data-banner";
import { Surface } from "@/components/ui/surface";
import { useHydrated } from "@/hooks/use-hydrated";
import { JiraIssueCard } from "@/modules/jira/components/jira-issue-card";
import { JiraIssueCardSkeleton } from "@/modules/jira/components/jira-page-skeleton";
import type { JiraIssuesResponse, JiraSprintDto, JiraSprintsResponse } from "@/modules/jira/lib/domain";
import { DEFAULT_TIME_ZONE } from "@/modules/day-calendar/lib/day-calendar-timezone";
import { sprintOptionLabel } from "@/modules/jira/lib/jira-sprint-dates";
import {
  resolveDefaultSprintFilter,
  type JiraSprintFilterValue
} from "@/modules/jira/lib/jira-sprint-filter";
export type { JiraSprintFilterValue };

function formatUpdated(iso: string): string {
  try {
    return format(new Date(iso), "d MMM yyyy, HH:mm", { locale: ptBR });
  } catch {
    return iso;
  }
}

/** Sprints plus the issues of the default sprint filter, read from the Jira cache on the server. */
export type JiraPageInitialData = {
  sprints: JiraSprintsResponse;
  issues: JiraIssuesResponse;
};

type JiraPageProps = {
  /** When present the first paint shows the tickets and the fetches on mount are skipped. */
  initialData?: JiraPageInitialData | null;
  /**
   * App time zone for sprint dates, resolved on the server (`SUMMARY_CRON_TZ` is not
   * visible to the browser) so both renders format the same calendar days.
   */
  timeZone?: string;
};

export function JiraPage({ initialData = null, timeZone = DEFAULT_TIME_ZONE }: JiraPageProps) {
  const hydrated = useHydrated();
  const [data, setData] = useState<JiraIssuesResponse | null>(initialData?.issues ?? null);
  const [sprintsMeta, setSprintsMeta] = useState<JiraSprintsResponse | null>(
    initialData?.sprints ?? null
  );
  const [sprintFilter, setSprintFilter] = useState<JiraSprintFilterValue>(() =>
    initialData ? resolveDefaultSprintFilter(initialData.sprints.sprints) : "all"
  );
  const [sprintFilterReady, setSprintFilterReady] = useState(initialData !== null);
  const sprintFilterInitializedRef = useRef(initialData !== null);
  // Seeded data already covers the first sprints load and the first issues load.
  const skipInitialSprintsLoadRef = useRef(initialData !== null);
  const skipInitialIssuesLoadRef = useRef(initialData !== null);
  const [configError, setConfigError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sprintsError, setSprintsError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(initialData === null);
  const [isLoadingSprints, setIsLoadingSprints] = useState(initialData === null);
  const loadSprints = useCallback(async () => {
    setIsLoadingSprints(true);
    setSprintsError(null);

    try {
      const response = await fetch("/api/jira/sprints", { cache: "no-store" });
      const body = (await response.json()) as JiraSprintsResponse & { error?: string };

      if (response.status === 503) {
        setConfigError(body.error ?? "Integração com o Jira não configurada.");
        setSprintsMeta(null);
        return;
      }

      if (!response.ok) {
        throw new Error(body.error ?? "Falha ao carregar sprints.");
      }

      setSprintsMeta(body);
      if (!sprintFilterInitializedRef.current) {
        setSprintFilter(resolveDefaultSprintFilter(body.sprints));
        sprintFilterInitializedRef.current = true;
      }
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Não foi possível carregar as sprints do Jira.";
      setSprintsError(message);
      setSprintsMeta(null);
    } finally {
      setIsLoadingSprints(false);
      setSprintFilterReady(true);
    }
  }, []);

  const loadIssues = useCallback(async () => {
      setIsLoading(true);
      setLoadError(null);

      try {
        const params = new URLSearchParams();
        if (sprintFilter !== "all") {
          params.set("sprint", sprintFilter);
        }
        const query = params.toString();
        const response = await fetch(`/api/jira/issues${query ? `?${query}` : ""}`, { cache: "no-store" });
        const body = (await response.json()) as JiraIssuesResponse & { error?: string };

        if (response.status === 503) {
          setConfigError(body.error ?? "Integração com o Jira não configurada.");
          setData(null);
          return;
        }

        if (!response.ok) {
          throw new Error(body.error ?? "Falha ao carregar tickets.");
        }

        setConfigError(null);
        setData(body);
        setLoadError(null);
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Não foi possível carregar os tickets do Jira.";
        setLoadError(message);
        if (!data) {
          toast.error(message);
        }
      } finally {
        setIsLoading(false);
      }
  }, [sprintFilter]);

  useEffect(() => {
    if (skipInitialSprintsLoadRef.current) {
      skipInitialSprintsLoadRef.current = false;
      return;
    }
    void loadSprints();
  }, [loadSprints]);

  useEffect(() => {
    if (configError || !sprintFilterReady) {
      return;
    }
    if (skipInitialIssuesLoadRef.current) {
      skipInitialIssuesLoadRef.current = false;
      return;
    }
    void loadIssues();
  }, [loadIssues, configError, sprintFilterReady]);

  const subtitle = data?.displayName
    ? `${data.displayName} · ${data.email}`
    : data?.email ?? "Tickets atribuídos a você";

  const sprintFilterLabel = useMemo(() => {
    if (sprintFilter === "all") {
      return "todas as sprints";
    }
    if (sprintFilter === "open") {
      return "sprints abertas";
    }
    const sprint = sprintsMeta?.sprints.find((item) => String(item.id) === sprintFilter);
    return sprint ? sprint.name : "sprint selecionada";
  }, [sprintFilter, sprintsMeta?.sprints]);

  // Shown in the closed trigger, so it is part of the server HTML: must not depend on the runtime zone.
  const sprintTriggerLabel = useMemo(() => {
    if (sprintFilter === "all") {
      return "Todas as sprints";
    }
    if (sprintFilter === "open") {
      return "Sprints abertas";
    }
    const sprint = sprintsMeta?.sprints.find((item) => String(item.id) === sprintFilter);
    return sprint ? sprintOptionLabel(sprint, timeZone) : null;
  }, [sprintFilter, sprintsMeta?.sprints, timeZone]);

  const sprintsByState = useMemo(() => {
    const groups: Record<JiraSprintDto["state"], JiraSprintDto[]> = {
      active: [],
      future: [],
      closed: []
    };
    for (const sprint of sprintsMeta?.sprints ?? []) {
      groups[sprint.state].push(sprint);
    }
    return groups;
  }, [sprintsMeta?.sprints]);

  const issueCount = data?.issues.length ?? 0;
  const staleMessage = data?.syncWarning ?? (loadError && data ? loadError : null);

  return (
    <section className="jira-page flex min-h-0 flex-1 flex-col gap-4" aria-label="Tickets do Jira">
      {staleMessage ? (
        <StaleDataBanner
          message={staleMessage}
          fetchedAt={data?.cachedAt}
          onRetry={() => void loadIssues()}
          isRetrying={isLoading}
          retryLabel="Atualizar"
        />
      ) : null}
      <Surface className="jira-page__toolbar panel overflow-hidden p-0">
        <div className="jira-page__toolbar-head">
          <div className="min-w-0 flex-1 space-y-1">
            <p className="jira-page__eyebrow">
              <span className="jira-task-dialog__key-dot" aria-hidden />
              Atribuídos a você
            </p>
            <p className="jira-page__subtitle">{subtitle}</p>
          </div>
        </div>

        <div className="jira-page__toolbar-body">
          <div className="jira-page__filters">
            <span id="jira-sprint-filter-label" className="jira-page__filter-label">
              Sprint
            </span>
            <Select
              value={sprintFilter}
              disabled={Boolean(configError) || isLoadingSprints}
              onValueChange={(value) => {
                if (value) {
                  setSprintFilter(value as JiraSprintFilterValue);
                }
              }}
            >
              <SelectTrigger
                id="jira-sprint-filter"
                className="jira-page__sprint-select min-w-[min(100%,300px)]"
                aria-labelledby="jira-sprint-filter-label"
                aria-label="Filtrar tickets por sprint"
              >
                <SelectValue placeholder="Selecione a sprint">{sprintTriggerLabel}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas as sprints</SelectItem>
                <SelectItem value="open">Sprints abertas</SelectItem>
                {sprintsByState.active.length > 0 ? (
                  <SelectGroup>
                    <SelectLabel>Ativas</SelectLabel>
                    {sprintsByState.active.map((sprint) => (
                      <SelectItem key={sprint.id} value={String(sprint.id)}>
                        {sprintOptionLabel(sprint, timeZone)}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                ) : null}
                {sprintsByState.future.length > 0 ? (
                  <SelectGroup>
                    <SelectLabel>Futuras</SelectLabel>
                    {sprintsByState.future.map((sprint) => (
                      <SelectItem key={sprint.id} value={String(sprint.id)}>
                        {sprintOptionLabel(sprint, timeZone)}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                ) : null}
                {sprintsByState.closed.length > 0 ? (
                  <SelectGroup>
                    <SelectLabel>Encerradas</SelectLabel>
                    {sprintsByState.closed.map((sprint) => (
                      <SelectItem key={sprint.id} value={String(sprint.id)}>
                        {sprintOptionLabel(sprint, timeZone)}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                ) : null}
              </SelectContent>
            </Select>
            {sprintsMeta ? (
              <span className="jira-page__board-hint">
                Board {sprintsMeta.boardName} · {sprintsMeta.projectKey}
              </span>
            ) : null}
          </div>

          <div className="jira-page__stats" aria-label="Resumo da listagem">
            <span className="jira-page__stat">
              <Ticket className="size-3.5 text-[var(--brand-bright)]" aria-hidden />
              <strong>{isLoading ? "—" : issueCount}</strong>
              {issueCount === 1 ? " ticket" : " tickets"}
            </span>
            <span className="jira-page__stat">
              <LayoutGrid className="size-3.5 text-[var(--app-text-muted)]" aria-hidden />
              {sprintFilterLabel}
            </span>
          </div>
        </div>

        {sprintsError ? <p className="jira-page__inline-error">{sprintsError}</p> : null}
      </Surface>

      {configError ? (
        <Surface variant="dashed" className="p-6 text-center text-sm text-[var(--app-text-muted)]">
          <p>{configError}</p>
          <p className="mt-2">
            Defina <code className="text-[var(--brand)]">JIRA_EMAIL</code> e{" "}
            <code className="text-[var(--brand)]">JIRA_TOKEN</code> no arquivo <code>.env</code> e reinicie o
            servidor.
          </p>
        </Surface>
      ) : null}

      {!configError && isLoading ? (
        <ul className="jira-page__grid" aria-busy="true" aria-label="Carregando tickets">
          {Array.from({ length: 4 }, (_, index) => (
            <li key={index}>
              <JiraIssueCardSkeleton />
            </li>
          ))}
        </ul>
      ) : null}

      {!configError && !isLoading && loadError && !data ? (
        <Surface variant="dashed" className="p-6 text-center text-sm text-destructive">
          {loadError}
        </Surface>
      ) : null}

      {!configError && !isLoading && !loadError && !staleMessage && data?.issues.length === 0 ? (
        <Surface variant="dashed" className="jira-page__empty p-8 text-center text-sm text-[var(--app-text-muted)]">
          <p className="jira-page__eyebrow jira-page__eyebrow--center">
            <span className="jira-task-dialog__key-dot" aria-hidden />
            Nenhum ticket
          </p>
          <p className="mt-2">Nenhum ticket em aberto atribuído a você para {sprintFilterLabel}.</p>
        </Surface>
      ) : null}

      {!configError && !isLoading && data && data.issues.length > 0 ? (
        <ul className="jira-page__grid" role="list">
          {data.issues.map((issue) => (
            <li key={issue.key}>
              <JiraIssueCard
                issue={issue}
                // Browser-timezone date: only rendered after hydration.
                updatedLabel={hydrated ? formatUpdated(issue.updated) : "…"}
              />
            </li>
          ))}
        </ul>
      ) : null}

    </section>
  );
}
