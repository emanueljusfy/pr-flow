import { describe, expect, it } from "vitest";
import type { MonitoredPrRaw } from "@/modules/prs/lib/domain";
import { buildPrReviewContext } from "@/modules/prs/lib/pr-review-context";
import { prReviewContextSchema } from "@/modules/prs/lib/pr-review-context-validation";

function rawPr(overrides: Partial<MonitoredPrRaw> = {}): MonitoredPrRaw {
  return {
    id: "PR_1",
    number: 1,
    title: "feat",
    url: "https://github.com/acme/a/pull/1",
    repository: "acme/a",
    createdAt: "2026-06-01T08:00:00Z",
    headSha: "abc",
    isDraft: false,
    authorLogin: "rigon",
    requestedReviewers: ["ana"],
    reviews: [
      { login: "ana", state: "COMMENTED", submittedAt: "2026-06-01T09:00:00Z", body: "please rename" },
      { login: "bruno", state: "APPROVED", submittedAt: "2026-06-01T09:30:00Z", body: "" }
    ],
    hasConflicts: false,
    hasUnresolvedComments: false,
    ...overrides
  };
}

function samplePrs(): MonitoredPrRaw[] {
  return [
    rawPr(),
    rawPr({ id: "PR_9", number: 9, url: "https://github.com/acme/a/pull/9", reviews: [] }),
    rawPr({ id: "PR_3", number: 3, url: "https://github.com/acme/b/pull/3", repository: "acme/b", authorLogin: undefined })
  ];
}

describe("buildPrReviewContext", () => {
  it("serializes two builds of the same input to the same bytes", () => {
    expect(JSON.stringify(buildPrReviewContext(samplePrs()))).toBe(JSON.stringify(buildPrReviewContext(samplePrs())));
  });

  it("does not depend on the order of the PRs, of the reviews or of the input keys", () => {
    const expected = JSON.stringify(buildPrReviewContext(samplePrs()));

    const shuffled = samplePrs()
      .reverse()
      .map((pr) => {
        const reversedKeys = Object.fromEntries(Object.entries(pr).reverse()) as unknown as MonitoredPrRaw;
        return { ...reversedKeys, reviews: [...pr.reviews].reverse() };
      });

    expect(JSON.stringify(buildPrReviewContext(shuffled))).toBe(expected);
  });

  it("does not change when only fields outside the snapshot change", () => {
    const expected = JSON.stringify(buildPrReviewContext(samplePrs()));

    const touched = samplePrs().map((pr) => ({
      ...pr,
      headSha: "def",
      isDraft: true,
      hasConflicts: true,
      hasUnresolvedComments: true,
      requestedReviewers: [],
      reviews: pr.reviews.map((review) => ({ ...review, body: `${review.body} (edited)` }))
    }));

    expect(JSON.stringify(buildPrReviewContext(touched))).toBe(expected);
  });

  it("keeps who reviewed, when and with which state, sorted by time", () => {
    const [first] = buildPrReviewContext([rawPr({ reviews: [...rawPr().reviews].reverse() })]);

    expect(first).toEqual({
      id: "PR_1",
      number: 1,
      title: "feat",
      url: "https://github.com/acme/a/pull/1",
      repository: "acme/a",
      authorLogin: "rigon",
      reviews: [
        { login: "ana", state: "COMMENTED", submittedAt: "2026-06-01T09:00:00Z" },
        { login: "bruno", state: "APPROVED", submittedAt: "2026-06-01T09:30:00Z" }
      ]
    });
  });

  it("changes when a review is added or a title is edited", () => {
    const base = JSON.stringify(buildPrReviewContext(samplePrs()));
    const extraReview = { login: "carla", state: "APPROVED", submittedAt: "2026-06-01T10:00:00Z" };

    const withReview = samplePrs().map((pr) => (pr.id === "PR_9" ? { ...pr, reviews: [extraReview] } : pr));
    const withTitle = samplePrs().map((pr) => (pr.id === "PR_9" ? { ...pr, title: "feat: renamed" } : pr));

    expect(JSON.stringify(buildPrReviewContext(withReview))).not.toBe(base);
    expect(JSON.stringify(buildPrReviewContext(withTitle))).not.toBe(base);
  });

  it("produces what the stored-row schema accepts without changing it", () => {
    const built = buildPrReviewContext(samplePrs());

    expect(JSON.stringify(prReviewContextSchema.parse(built))).toBe(JSON.stringify(built));
  });
});
