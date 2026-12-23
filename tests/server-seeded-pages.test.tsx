import { act, type ReactElement } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DashboardPage } from "@/modules/dashboard/components/dashboard-page";
import { useDashboardBriefing } from "@/modules/dashboard/hooks/use-dashboard-briefing";
import type { DashboardBriefingSeed } from "@/modules/dashboard/lib/dashboard-briefing-seed";
import type { DashboardInitialData } from "@/modules/dashboard/lib/dashboard-initial-data-types";
import { JiraPage, type JiraPageInitialData } from "@/modules/jira/components/jira-page";
import type { JiraIssueDto } from "@/modules/jira/lib/domain";
import { todayLocalDateString } from "@/modules/journal/lib/notebook-day";
import { PrMonitorPage } from "@/modules/prs/components/pr-monitor-page";
import { PrReviewerQueuePage } from "@/modules/prs/components/pr-reviewer-queue-page";
import { usePrMonitorSync } from "@/modules/prs/hooks/use-pr-monitor-sync";
import { usePrReviewerQueueSync } from "@/modules/prs/hooks/use-pr-reviewer-queue-sync";
import type { PrApiSuccess, ReviewerQueueApiResponse } from "@/modules/prs/lib/domain";
import { loadPrMonitorLastSync, savePrMonitorLastSync } from "@/modules/prs/lib/pr-monitor-cache";

// renderToString does not wait for lazy chunks, so the on-demand markdown renderer would show
// its skeleton here. Next's own server render resolves it; this keeps the briefing assertions
// about the seeded content itself.
vi.mock("@/components/markdown/lazy-markdown", async () => {
  const { default: MarkdownBasic } = await import("@/components/markdown/markdown-basic");
  return {
    LazyMarkdown: ({ markdown }: { markdown: string }) => <MarkdownBasic markdown={markdown} />,
    preloadMarkdown: () => {}
  };
});
vi.mock("@/modules/prs/hooks/use-weather-forecast", () => ({
  useWeatherForecast: () => ({ status: "error", forecast: null })
}));

vi.mock("@/modules/day-calendar/components/dashboard-day-calendar-widget", () => ({
  DashboardDayCalendarWidget: () => null
}));
vi.mock("@/modules/vacation-countdown/components/dashboard-vacation-widget", () => ({
  DashboardVacationWidget: () => null
}));
vi.mock("@/modules/shortcut-deck/components/dashboard-shortcut-deck", () => ({
  DashboardShortcutDeck: () => null
}));
vi.mock("@/modules/pr-ai-review/components/ai-review-panel", () => ({
  AiReviewPanel: () => null
}));
vi.mock("@/modules/pr-ai-review/hooks/use-ai-review-runs", () => ({
  useAiReviewRuns: () => ({
    runs: [],
    busy: false,
    refresh: async () => {},
    markRunning: () => {},
    clearExpectRunning: () => {}
  })
}));

const monitorSeed: PrApiSuccess = {
  status: "ok",
  fetchedAt: "2026-05-28T12:00:00Z",
  githubLogin: "rigon",
  data: [
    {
      id: "PR_7",
      number: 7,
      title: "seeded on the server",
      url: "https://github.com/acme/a/pull/7",
      repository: "acme/a",
      createdAt: "2026-05-28T10:00:00Z",
      avaliou: [],
      naoAvaliou: ["ana"],
      semReviewersSolicitados: false,
      aprovou: [],
      solicitouAlteracoes: [],
      pendente: ["ana"],
      requestedReviewersCount: 1,
      statusGeral: "pending_review",
      slackShare: { channel: "dev", sharedAt: "2026-05-28T11:30:00Z" }
    } as PrApiSuccess["data"][number]
  ]
};

const queueSeed = {
  status: "ok",
  fetchedAt: "2026-05-28T12:00:00Z",
  githubLogin: "rigon",
  data: []
} satisfies ReviewerQueueApiResponse;

const jiraSeed: JiraPageInitialData = {
  sprints: {
    boardId: 1,
    boardName: "Board",
    projectKey: "JOR",
    cachedAt: "2026-05-28T12:00:00.000Z",
    sprints: [
      {
        id: 4943,
        name: "Sprint 24",
        state: "active",
        startDate: "2026-05-18T12:00:00.000Z",
        endDate: "2026-05-29T12:00:00.000Z"
      }
    ]
  },
  issues: {
    email: "a@b.com",
    displayName: "Dev",
    sprintFilter: "4943",
    cachedAt: "2026-05-28T12:00:00.000Z",
    issues: [
      {
        key: "JOR-1",
        summary: "Ticket seeded on the server",
        statusName: "Em andamento",
        statusCategoryKey: "indeterminate",
        issueTypeName: "Task",
        priorityName: "High",
        updated: "2026-05-28T11:00:00.000Z",
        browseUrl: "https://jira.example/browse/JOR-1"
      } as JiraIssueDto
    ]
  } as JiraPageInitialData["issues"]
};

function dashboardSeed(day: string): DashboardInitialData {
  return {
    hubStats: { openPrs: 3, pendingReviews: 2, jiraSprintTickets: 4, jiraSprintLabel: "Sprint 24" },
    briefing: {
      status: "ok",
      day,
      previousBusinessDay: "2026-05-27",
      summary: "## Briefing do servidor",
      generatedAt: "2026-05-28T10:00:00.000Z"
    },
    streak: {
      currentStreak: 5,
      today: day,
      todayPending: false,
      strip: [{ notebookDay: day, status: "filled" }]
    }
  };
}

// Sprint boundaries that fall on different calendar days depending on the zone:
// the start is 17 May in Sao Paulo and 18 May in UTC, the end is 30 May in Tokyo.
const zoneSensitiveJiraSeed: JiraPageInitialData = {
  ...jiraSeed,
  sprints: {
    ...jiraSeed.sprints,
    sprints: [
      {
        ...jiraSeed.sprints.sprints[0],
        startDate: "2026-05-18T01:30:00.000Z",
        endDate: "2026-05-29T23:30:00.000Z"
      }
    ]
  }
};

/** The Docker image runs in UTC while the browser is in the user's zone. */
const dockerAndBrowserZones = { server: "UTC", browser: "America/Sao_Paulo" };

const hydratedCleanups: Array<() => void> = [];

/** Server-renders `ui`, then hydrates it and reports any hydration error React raised. */
async function hydrateServerHtml(ui: ReactElement, zones?: { server: string; browser: string }) {
  if (zones) {
    process.env.TZ = zones.server;
  }
  const html = renderToString(ui);
  if (zones) {
    process.env.TZ = zones.browser;
  }
  const container = document.createElement("div");
  container.innerHTML = html;
  document.body.appendChild(container);

  const recoverableErrors: unknown[] = [];
  let root!: ReturnType<typeof hydrateRoot>;
  await act(async () => {
    root = hydrateRoot(container, ui, {
      onRecoverableError: (error) => recoverableErrors.push(error)
    });
  });

  hydratedCleanups.push(() => {
    act(() => root.unmount());
    container.remove();
  });

  return { html, container, recoverableErrors };
}

describe("server-seeded pages", () => {
  let consoleError: { mock: { calls: unknown[][] }; mockRestore: () => void };

  const originalTz = process.env.TZ;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) }) as Response)
    );
    consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    if (originalTz === undefined) {
      delete process.env.TZ;
    } else {
      process.env.TZ = originalTz;
    }
    hydratedCleanups.splice(0).forEach((cleanup) => cleanup());
    consoleError.mockRestore();
    vi.unstubAllGlobals();
    localStorage.clear();
    sessionStorage.clear();
  });

  function expectNoHydrationErrors(recoverableErrors: unknown[]) {
    expect(recoverableErrors).toEqual([]);
    const hydrationLogs = consoleError.mock.calls.filter((call) =>
      /hydrat|did not match/i.test(String(call[0]))
    );
    expect(hydrationLogs).toEqual([]);
  }

  describe("/prs", () => {
    it("puts the PR list in the server HTML and hydrates without mismatch", async () => {
      const ui = <PrMonitorPage initialResponse={monitorSeed} />;
      const { html, container, recoverableErrors } = await hydrateServerHtml(ui);

      expect(html).toContain("seeded on the server");
      expect(html).not.toContain("pr-monitor-skeleton");
      expect(container).toHaveTextContent("seeded on the server");
      expectNoHydrationErrors(recoverableErrors);
    });

    it("renders the skeleton on the server when there is no seed", () => {
      const html = renderToString(<PrMonitorPage />);
      expect(html).toContain("pr-monitor-skeleton");
    });

    it("keeps the seed over an older localStorage copy, without a request on mount", async () => {
      savePrMonitorLastSync({ ...monitorSeed, fetchedAt: "2026-05-27T08:00:00Z", data: [] });
      const fresher: PrApiSuccess = { ...monitorSeed, fetchedAt: "2026-05-28T12:05:00Z" };
      vi.mocked(fetch).mockResolvedValue({ ok: true, json: async () => fresher } as Response);

      const { result } = renderHook(() => usePrMonitorSync(monitorSeed));

      expect(result.current.loading).toBe(false);
      expect(result.current.isFetching).toBe(false);
      expect(result.current.response).toBe(monitorSeed);
      await act(async () => {});
      expect(fetch).not.toHaveBeenCalled();

      // The next silent read (what the periodic refresh does) brings the newer data in.
      await act(async () => {
        await result.current.reload();
      });
      expect(result.current.response).toEqual(fresher);
      expect(fetch).toHaveBeenCalledWith("/api/prs", { method: "GET", cache: "no-store" });
      expect(result.current.isFetching).toBe(false);
      expect(loadPrMonitorLastSync()?.fetchedAt).toBe(fresher.fetchedAt);
    });

    it("keeps showing the seed when the background revalidation fails", async () => {
      const { result } = renderHook(() => usePrMonitorSync(monitorSeed));

      await act(async () => {
        await result.current.reload();
      });
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(result.current.response).toBe(monitorSeed);
      expect(result.current.loading).toBe(false);
    });
  });

  describe("/prs/reviews", () => {
    it("renders the seeded queue on the server instead of the skeleton", async () => {
      const ui = <PrReviewerQueuePage initialResponse={queueSeed} />;
      const { html, recoverableErrors } = await hydrateServerHtml(ui);

      expect(html).toContain("Nada na fila");
      expect(html).not.toContain("review-queue-card--skeleton");
      // Browser-timezone label is left out of the server HTML and added after hydration.
      expect(html).not.toContain("Sincronizado em");
      expectNoHydrationErrors(recoverableErrors);
    });

    it("starts from the seed without a loading state or a request", async () => {
      const { result } = renderHook(() => usePrReviewerQueueSync(queueSeed));

      expect(result.current.loading).toBe(false);
      expect(result.current.isFetching).toBe(false);
      expect(result.current.response).toBe(queueSeed);
      await act(async () => {});
      expect(fetch).not.toHaveBeenCalled();
      expect(result.current.response).toBe(queueSeed);
    });
  });

  describe("/dashboard", () => {
    it("puts counters, briefing and streak in the server HTML and hydrates without mismatch", async () => {
      const day = todayLocalDateString();
      const ui = <DashboardPage initialData={dashboardSeed(day)} />;
      const { html, container, recoverableErrors } = await hydrateServerHtml(ui);

      expect(html).toContain("3 abertas, 2 para revisar");
      expect(html).toContain("4 tickets na sprint, Sprint 24");
      expect(html).toContain("Briefing do servidor");
      expect(html).toContain('data-testid="journal-streak-count"');
      expect(html).not.toMatch(/Carregando briefing|Carregando streak/);
      // Browser-timezone "updated at" line only appears after hydration.
      const updatedAt = new Date("2026-05-28T10:00:00.000Z").toLocaleString("pt-BR");
      expect(html).not.toContain(updatedAt);
      expect(container).toHaveTextContent(updatedAt);
      expect(container.querySelector('[data-testid="dashboard-briefing"]')).toHaveTextContent(
        /Briefing do servidor/
      );
      expectNoHydrationErrors(recoverableErrors);
      expect(fetch).not.toHaveBeenCalled();
    });

    it("does not fetch hub stats, briefing or streak when seeded", async () => {
      render(<DashboardPage initialData={dashboardSeed(todayLocalDateString())} />);

      expect(screen.getByTestId("hub-stat-prs")).toHaveTextContent("3");
      expect(screen.getByTestId("hub-stat-jira")).toHaveTextContent("4");
      expect(screen.getByTestId("journal-streak-count")).toHaveTextContent("5");
      expect(screen.getByTestId("dashboard-briefing")).toHaveTextContent("Briefing do servidor");
      await act(async () => {});
      expect(fetch).not.toHaveBeenCalled();
    });

    it("falls back to client fetches for the pieces the server could not read", async () => {
      render(<DashboardPage initialData={{ hubStats: null, briefing: null, streak: null }} />);

      await waitFor(() => {
        const urls = vi.mocked(fetch).mock.calls.map((call) => String(call[0]));
        expect(urls).toEqual(
          expect.arrayContaining([
            "/api/prs",
            "/api/prs/reviewer-queue",
            "/api/jira/sprints",
            "/api/journal/streak",
            expect.stringContaining("/api/dashboard/briefing?day=")
          ])
        );
      });
    });

    it("refetches the briefing when the server day differs from the browser day", async () => {
      const browserDay = todayLocalDateString();
      const seed: DashboardBriefingSeed = {
        status: "ok",
        day: "2020-01-01",
        previousBusinessDay: "2019-12-31",
        summary: "stale day",
        generatedAt: "2020-01-01T10:00:00.000Z"
      };
      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        json: async () => ({ status: "not_generated", day: browserDay, previousBusinessDay: "2026-05-27" })
      } as Response);

      const { result } = renderHook(() => useDashboardBriefing(undefined, seed));

      await waitFor(() => expect(result.current.loadState).toBe("waiting"));
      expect(result.current.day).toBe(browserDay);
      expect(result.current.summary).toBeNull();
      expect(fetch).toHaveBeenCalledWith(`/api/dashboard/briefing?day=${browserDay}`, {
        cache: "no-store"
      });
    });
  });

  describe("server in UTC, browser in America/Sao_Paulo", () => {
    it.each([
      ["/prs", () => <PrMonitorPage initialResponse={monitorSeed} />],
      ["/prs/reviews", () => <PrReviewerQueuePage initialResponse={queueSeed} />],
      ["/dashboard", () => <DashboardPage initialData={dashboardSeed(todayLocalDateString())} />]
    ])("hydrates %s without mismatch", async (_route, buildUi) => {
      const { recoverableErrors } = await hydrateServerHtml(buildUi(), dockerAndBrowserZones);

      expectNoHydrationErrors(recoverableErrors);
    });
  });

  describe("/jira", () => {
    it("puts the tickets in the server HTML and hydrates without mismatch", async () => {
      const ui = <JiraPage initialData={jiraSeed} />;
      const { html, container, recoverableErrors } = await hydrateServerHtml(ui);

      expect(html).toContain("Ticket seeded on the server");
      expect(html).not.toContain("Carregando tickets");
      expect(container).toHaveTextContent("Board Board · JOR");
      expectNoHydrationErrors(recoverableErrors);
      expect(fetch).not.toHaveBeenCalled();
    });

    it("renders the same sprint range in the server HTML whatever zone the process runs in", () => {
      const ui = <JiraPage initialData={zoneSensitiveJiraSeed} timeZone="America/Sao_Paulo" />;
      const htmlByZone = ["UTC", "America/Sao_Paulo", "Asia/Tokyo", "Pacific/Kiritimati"].map((zone) => {
        process.env.TZ = zone;
        // Guards the test itself: the runtime zone really changed.
        expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(zone);
        return renderToString(ui);
      });

      expect(htmlByZone[0]).toContain("Sprint 24 (17 mai – 29 mai 2026)");
      expect(new Set(htmlByZone).size).toBe(1);
    });

    it("hydrates without mismatch when the server and the browser are in different zones", async () => {
      const ui = <JiraPage initialData={zoneSensitiveJiraSeed} timeZone="America/Sao_Paulo" />;
      const { html, container, recoverableErrors } = await hydrateServerHtml(ui, dockerAndBrowserZones);

      expect(html).toContain("Sprint 24 (17 mai – 29 mai 2026)");
      expect(container).toHaveTextContent("Sprint 24 (17 mai – 29 mai 2026)");
      // Browser-timezone "updated at" label only appears after hydration.
      expect(html).not.toContain("28 mai 2026");
      expect(container).toHaveTextContent("Atualizado 28 mai 2026, 08:00");
      expectNoHydrationErrors(recoverableErrors);
    });

    it("skips the fetches on mount when seeded", async () => {
      render(<JiraPage initialData={jiraSeed} />);

      expect(screen.getByText("Ticket seeded on the server")).toBeInTheDocument();
      await act(async () => {});
      expect(fetch).not.toHaveBeenCalled();
    });
  });
});
