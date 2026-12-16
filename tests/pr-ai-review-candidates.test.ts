import { describe, expect, it } from "vitest";
import { matchesAuthor, selectAiReviewCandidates } from "@/modules/pr-ai-review/lib/candidates";
import type { ReviewerQueuePr } from "@/modules/prs/lib/domain";

function pr(overrides: Partial<ReviewerQueuePr> & { number: number }): ReviewerQueuePr {
  return {
    id: `id-${overrides.number}`,
    title: `PR ${overrides.number}`,
    url: `https://github.com/${overrides.repository ?? "jusfy/justracker-thanos"}/pull/${overrides.number}`,
    repository: "jusfy/justracker-thanos",
    myReviewStatus: "pending",
    authorLogin: "cavanus",
    isDraft: false,
    headSha: "abc",
    ...overrides
  };
}

const urls = (prs: ReviewerQueuePr[]) => prs.map((item) => item.number);

const anyFilter = { repositories: [] as Array<{ repository: string; authorLogins: string[] }> };

describe("selectAiReviewCandidates", () => {
  it("per-repo reviewAuthors filter", () => {
    const queue = [
      pr({ number: 1, repository: "jusfy/jusfy-lawsuit", authorLogin: "LeoCaldeiraJusfy" }),
      pr({ number: 2, repository: "jusfy/jusfy-lawsuit", authorLogin: "other" }),
      pr({ number: 3, repository: "jusfy/jusfy-lawsuit", authorLogin: "anyone" }),
      pr({ number: 4, repository: "jusfy/jusfy-front", authorLogin: "leocaldeirajusfy" })
    ];

    expect(
      urls(
        selectAiReviewCandidates(
          queue,
          {
            repositories: [{ repository: "jusfy/jusfy-lawsuit", authorLogins: ["leocaldeirajusfy"] }]
          },
          []
        )
      )
    ).toEqual([1]);

    expect(
      urls(
        selectAiReviewCandidates(
          queue,
          { repositories: [{ repository: "jusfy/jusfy-lawsuit", authorLogins: [] }] },
          []
        )
      )
    ).toEqual([1, 2, 3]);

    expect(
      urls(
        selectAiReviewCandidates(
          queue,
          {
            repositories: [
              { repository: "jusfy/jusfy-lawsuit", authorLogins: ["leocaldeirajusfy"] },
              { repository: "jusfy/jusfy-front", authorLogins: null as unknown as string[] }
            ].filter((entry) => Array.isArray(entry.authorLogins))
          },
          []
        )
      )
    ).toEqual([1]);
  });

  it("empty reviewAuthors on repo admits any author", () => {
    const queue = [
      pr({ number: 1, repository: "jusfy/jusfy-lawsuit", authorLogin: "a" }),
      pr({ number: 2, repository: "jusfy/jusfy-front", authorLogin: "b" })
    ];
    expect(
      urls(
        selectAiReviewCandidates(
          queue,
          { repositories: [{ repository: "jusfy/jusfy-lawsuit", authorLogins: [] }] },
          []
        )
      )
    ).toEqual([1]);
  });

  it("strips leading at from authorLogin when matching allowlist", () => {
    expect(matchesAuthor("@LeoCaldeiraJusfy", ["leocaldeirajusfy"])).toBe(true);
    expect(matchesAuthor("LeoCaldeiraJusfy", ["@leocaldeirajusfy"])).toBe(true);
  });

  it("does not match via repo_pattern glob", () => {
    const queue = [
      pr({ number: 1, repository: "jusfy/justracker-thanos" }),
      pr({ number: 2, repository: "jusfy/justracker-stats-ui" })
    ];
    // Only exact configured slug — a glob-like name is not special-cased.
    expect(
      urls(
        selectAiReviewCandidates(
          queue,
          { repositories: [{ repository: "jusfy/justracker-thanos", authorLogins: [] }] },
          []
        )
      )
    ).toEqual([1]);
  });

  it("skips drafts", () => {
    const queue = [pr({ number: 1, isDraft: true }), pr({ number: 2 })];
    expect(urls(selectAiReviewCandidates(queue, anyFilter, []))).toEqual([2]);
  });

  it("skips head sha already attempted", () => {
    const queue = [
      pr({ number: 1, headSha: "abc" }),
      pr({ number: 2, headSha: "def" }),
      pr({ number: 3, headSha: "abc" })
    ];
    const attempted = [
      { prUrl: queue[0].url, headSha: "abc" },
      { prUrl: queue[1].url, headSha: "abc" },
      { prUrl: queue[2].url, headSha: "abc" }
    ];
    expect(urls(selectAiReviewCandidates(queue, anyFilter, attempted))).toEqual([2]);
  });

  it("keeps empty headSha as candidate", () => {
    const queue = [pr({ number: 1, headSha: "" }), pr({ number: 2, headSha: "abc" })];
    const attempted = [
      { prUrl: queue[0].url, headSha: "" },
      { prUrl: queue[1].url, headSha: "abc" }
    ];
    expect(urls(selectAiReviewCandidates(queue, anyFilter, attempted))).toEqual([1]);
  });

  it("skips reviewed status when current head was already attempted", () => {
    const queue = [
      pr({ number: 1, myReviewStatus: "reviewed", headSha: "abc" }),
      pr({ number: 2, myReviewStatus: "reviewed", headSha: "def" })
    ];
    const attempted = [{ prUrl: queue[0].url, headSha: "abc" }];
    expect(urls(selectAiReviewCandidates(queue, anyFilter, attempted))).toEqual([2]);
  });

  it("skips reviewed without headSha", () => {
    const queue = [
      pr({ number: 1, myReviewStatus: "reviewed", headSha: "" }),
      pr({ number: 2, myReviewStatus: "pending", headSha: "" })
    ];
    expect(urls(selectAiReviewCandidates(queue, anyFilter, []))).toEqual([2]);
  });
});
