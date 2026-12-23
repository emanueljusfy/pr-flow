"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { ArrowRight, GitPullRequest, Ticket } from "lucide-react";
import { Surface } from "@/components/ui/surface";
import { Skeleton } from "@/components/ui/skeleton";
import {
  emptyDashboardHubStats,
  fetchDashboardHubStats,
  type DashboardHubStats
} from "@/modules/dashboard/lib/dashboard-hub-stats";
import {
  loadDashboardHubStatsCache,
  saveDashboardHubStatsCache
} from "@/modules/dashboard/lib/dashboard-widget-cache";

const hubLinks = [
  {
    href: "/prs",
    title: "Pull Requests",
    icon: GitPullRequest,
    statId: "prs"
  },
  {
    href: "/jira",
    title: "Jira",
    icon: Ticket,
    statId: "jira"
  }
] as const;

function pluralize(count: number, singular: string, plural: string): string {
  return count === 1 ? singular : plural;
}

type HubStatContent =
  | {
      kind: "count";
      value: number;
      unit: string;
      ariaLabel: string;
      detail?: ReactNode;
    }
  | { kind: "unavailable" };

function buildHubStat(item: (typeof hubLinks)[number], stats: DashboardHubStats): HubStatContent {
  if (item.statId === "prs") {
    if (stats.openPrs === null) {
      return { kind: "unavailable" };
    }

    const unit = pluralize(stats.openPrs, "aberta", "abertas");
    const pending = stats.pendingReviews ?? 0;
    const ariaLabel =
      pending > 0
        ? `${stats.openPrs} ${unit}, ${pending} para revisar`
        : `${stats.openPrs} ${unit}`;

    return {
      kind: "count",
      value: stats.openPrs,
      unit,
      ariaLabel,
      detail:
        pending > 0 ? (
          <Link
            href="/prs/reviews"
            className="text-sm font-medium text-[var(--app-accent)] underline-offset-2 hover:underline"
          >
            {pending} para revisar
          </Link>
        ) : undefined
    };
  }

  if (item.statId === "jira") {
    if (stats.jiraSprintTickets === null) {
      return { kind: "unavailable" };
    }

    if (stats.jiraSprintTickets === 0) {
      const ariaLabel = stats.jiraSprintLabel
        ? `Nenhum ticket na sprint ${stats.jiraSprintLabel}`
        : "Nenhum ticket na sprint";
      return {
        kind: "count",
        value: 0,
        unit: "na sprint",
        ariaLabel,
        detail: stats.jiraSprintLabel ? (
          <span className="text-sm text-[var(--app-text-muted)]">{stats.jiraSprintLabel}</span>
        ) : (
          <span className="text-sm text-[var(--app-text-muted)]">Nenhum ticket</span>
        )
      };
    }

    const unit = pluralize(stats.jiraSprintTickets, "ticket na sprint", "tickets na sprint");
    const ariaLabel = stats.jiraSprintLabel
      ? `${stats.jiraSprintTickets} ${unit}, ${stats.jiraSprintLabel}`
      : `${stats.jiraSprintTickets} ${unit}`;

    return {
      kind: "count",
      value: stats.jiraSprintTickets,
      unit,
      ariaLabel,
      detail: stats.jiraSprintLabel ? (
        <span className="text-sm text-[var(--app-text-muted)]">{stats.jiraSprintLabel}</span>
      ) : undefined
    };
  }

  return { kind: "unavailable" };
}

function HubCardHeader({ item }: { item: (typeof hubLinks)[number] }) {
  const Icon = item.icon;

  return (
    <>
      <div className="flex items-start justify-between gap-2">
        <span className="flex size-9 items-center justify-center rounded-lg border border-[var(--brand-border)] bg-[var(--brand-dim)] text-[var(--brand-bright)]">
          <Icon className="size-4" aria-hidden />
        </span>
        <ArrowRight
          className="size-4 shrink-0 text-[var(--app-text-muted)] transition-colors group-hover:text-[var(--app-text)]"
          aria-hidden
        />
      </div>
      <h3 className="text-sm font-semibold text-[var(--app-text)]">{item.title}</h3>
    </>
  );
}

function HubCardStat({
  item,
  stats,
  isLoading
}: {
  item: (typeof hubLinks)[number];
  stats: DashboardHubStats;
  isLoading: boolean;
}) {
  if (isLoading) {
    return (
      <div className="space-y-2" data-testid={`hub-stat-${item.statId}`}>
        <Skeleton className="h-9 w-14" />
        <Skeleton className="h-3.5 w-20" />
      </div>
    );
  }

  const stat = buildHubStat(item, stats);

  if (stat.kind === "unavailable") {
    return (
      <p
        className="text-sm text-[var(--app-text-muted)]"
        data-testid={`hub-stat-${item.statId}`}
      >
        Indisponível
      </p>
    );
  }

  return (
    <div
      className="space-y-1"
      role="status"
      aria-label={stat.ariaLabel}
      data-testid={`hub-stat-${item.statId}`}
    >
      <div className="flex items-baseline gap-2">
        <span className="text-3xl font-semibold tabular-nums leading-none tracking-tight text-[var(--brand-bright)] sm:text-4xl">
          {stat.value}
        </span>
        <span className="pb-0.5 text-sm font-medium text-[var(--app-accent)]">{stat.unit}</span>
      </div>
      {stat.detail ? <div className="pt-0.5">{stat.detail}</div> : null}
    </div>
  );
}

type DashboardHubProps = {
  /** Stats read on the server; when present the hub skips its own fetch on mount. */
  initialStats?: DashboardHubStats | null;
};

export function DashboardHub({ initialStats = null }: DashboardHubProps) {
  const [stats, setStats] = useState<DashboardHubStats>(initialStats ?? emptyDashboardHubStats);
  const [isLoading, setIsLoading] = useState(initialStats === null);

  useEffect(() => {
    if (initialStats) {
      saveDashboardHubStatsCache(initialStats);
      return;
    }

    const cached = loadDashboardHubStatsCache();
    if (cached) {
      setStats(cached);
      setIsLoading(false);
    }

    const controller = new AbortController();

    void (async () => {
      try {
        const next = await fetchDashboardHubStats(controller.signal);
        if (!controller.signal.aborted) {
          setStats(next);
          saveDashboardHubStatsCache(next);
        }
      } catch {
        if (!controller.signal.aborted && !cached) {
          setStats(emptyDashboardHubStats);
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    })();

    return () => controller.abort();
    // Seed is only read on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <section aria-label="Atalhos dos módulos" className="grid gap-3 sm:grid-cols-2">
      {hubLinks.map((item) => {
        const pendingReviews = stats.pendingReviews ?? 0;
        const showReviewLink = item.statId === "prs" && !isLoading && pendingReviews > 0;

        if (showReviewLink) {
          return (
            <Surface
              key={item.href}
              className="group flex h-full flex-col gap-4 p-4 transition-[filter,transform] duration-200 hover:brightness-[1.03] hover:-translate-y-px"
            >
              <Link
                href={item.href}
                className="flex flex-col gap-3 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 rounded-md"
              >
                <HubCardHeader item={item} />
              </Link>
              <HubCardStat item={item} stats={stats} isLoading={isLoading} />
            </Surface>
          );
        }

        return (
          <Link
            key={item.href}
            href={item.href}
            className="group block rounded-[14px] outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <Surface className="flex h-full flex-col gap-4 p-4 transition-[filter,transform] duration-200 group-hover:brightness-[1.03] group-hover:-translate-y-px">
              <HubCardHeader item={item} />
              <HubCardStat item={item} stats={stats} isLoading={isLoading} />
            </Surface>
          </Link>
        );
      })}
    </section>
  );
}
