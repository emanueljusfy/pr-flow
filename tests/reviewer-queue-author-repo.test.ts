import { describe, expect, it } from "vitest";
import { buildReviewerQueue } from "@/modules/prs/lib/reviewer-queue-service";
import type { MonitoredPrRaw } from "@/modules/prs/lib/domain";

function raw(overrides: Partial<MonitoredPrRaw> & { id: string; number: number }): MonitoredPrRaw {
  return {
    title: "t",
    url: `https://github.com/jusfy/x/pull/${overrides.number}`,
    repository: "jusfy/x",
    createdAt: "2026-01-01T00:00:00Z",
    authorLogin: "alguem",
    requestedReviewers: [],
    reviews: [],
    ...overrides
  };
}

describe("reviewer queue author repo", () => {
  it("fallback to isReviewerPullRequest when no review repos", () => {
    const items = [
      raw({
        id: "requested",
        number: 1,
        title: "pedida",
        authorLogin: "alguem",
        repository: "jusfy/other-repo",
        requestedReviewers: ["emanueljusfy"]
      }),
      raw({
        id: "filtered-out-without-request",
        number: 2,
        title: "sem pedido",
        authorLogin: "felipegmotta",
        repository: "jusfy/jusfy-lawsuit",
        requestedReviewers: []
      })
    ];

    const queue = buildReviewerQueue(items, "emanueljusfy", { repositories: [] });
    expect(queue.map((item) => item.id)).toEqual(["requested"]);
  });
});
