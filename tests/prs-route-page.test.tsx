import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import PrsPage, { dynamic } from "@/app/(shell)/prs/page";
import { PrCacheNotReadyError } from "@/modules/prs/lib/pr-cache-errors";
import type { PrApiResponse } from "@/modules/prs/lib/domain";

const getMonitorFromCache = vi.fn();

vi.mock("@/modules/prs/lib/pr-read-service", () => ({
  getMonitorFromCache: () => getMonitorFromCache()
}));
vi.mock("@/modules/slack/lib/slack-config", () => ({
  isSlackConfigured: () => false
}));
vi.mock("@/modules/prs/components/pr-monitor-page", () => ({
  PrMonitorPage: ({ initialResponse }: { initialResponse?: PrApiResponse | null }) => (
    <div data-testid="pr-monitor-page" data-seed={initialResponse ? initialResponse.status : "none"} />
  )
}));

describe("PrsPage route", () => {
  beforeEach(() => {
    getMonitorFromCache.mockReset();
  });

  it("passes the cached monitor snapshot to the client page", async () => {
    getMonitorFromCache.mockResolvedValue({
      status: "ok",
      fetchedAt: "2026-05-28T12:00:00Z",
      githubLogin: "rigon",
      data: []
    });

    render(await PrsPage());

    expect(screen.getByRole("heading", { name: "Minhas PRs" })).toBeInTheDocument();
    expect(screen.getByTestId("pr-monitor-page")).toHaveAttribute("data-seed", "ok");
  });

  it.each([
    ["the cache is not ready", new PrCacheNotReadyError()],
    ["the database is unavailable", new Error("unable to open database file")]
  ])("still renders, without a seed, when %s", async (_label, error) => {
    getMonitorFromCache.mockRejectedValue(error);

    render(await PrsPage());

    expect(screen.getByTestId("pr-monitor-page")).toHaveAttribute("data-seed", "none");
  });

  it("is rendered per request instead of being prerendered at build time", () => {
    expect(dynamic).toBe("force-dynamic");
  });
});
