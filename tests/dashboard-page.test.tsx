import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import DashboardRoutePage, { dynamic } from "@/app/(shell)/dashboard/page";
import type { DashboardInitialData } from "@/modules/dashboard/lib/dashboard-initial-data-types";

const initialData: DashboardInitialData = {
  hubStats: { openPrs: 3, pendingReviews: 1, jiraSprintTickets: 2, jiraSprintLabel: "Sprint 24" },
  briefing: null,
  streak: null
};

vi.mock("@/modules/dashboard/lib/dashboard-initial-data", () => ({
  loadDashboardInitialData: async () => initialData
}));

vi.mock("@/modules/dashboard/components/dashboard-page", () => ({
  DashboardPage: ({ initialData: seed }: { initialData?: DashboardInitialData }) => (
    <div data-testid="dashboard-page" data-open-prs={seed?.hubStats?.openPrs ?? "none"} />
  )
}));

describe("DashboardRoutePage", () => {
  it("renders page header and hands the server-read data to the client page", async () => {
    render(await DashboardRoutePage());
    expect(screen.getByRole("heading", { name: /^dashboard$/i })).toBeInTheDocument();
    expect(screen.getByTestId("dashboard-page")).toHaveAttribute("data-open-prs", "3");
  });

  it("is rendered per request instead of being prerendered at build time", () => {
    expect(dynamic).toBe("force-dynamic");
  });
});
