import { describe, expect, it } from "vitest";
import { selectAiReviewCandidates } from "@/modules/pr-ai-review/lib/candidates";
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

describe("selectAiReviewCandidates", () => {
  it("filters by repo pattern and author", () => {
    const queue = [
      pr({ number: 1, repository: "jusfy/justracker-thanos" }),
      pr({ number: 2, repository: "jusfy/jusfy-backend" }),
      pr({ number: 3, repository: "jusfy/justracker-stats-ui", authorLogin: "Cavanus" }),
      pr({ number: 4, authorLogin: "someone-else" }),
      pr({ number: 5, myReviewStatus: "dismissed" })
    ];
    const filter = { authorLogins: ["cavanus"], repoPattern: "justracker-*" };
    expect(urls(selectAiReviewCandidates(queue, filter, []))).toEqual([1, 3, 5]);

    // Empty pattern admits any repo (author filter still applies).
    expect(urls(selectAiReviewCandidates(queue, { authorLogins: ["cavanus"], repoPattern: "" }, []))).toEqual([
      1, 2, 3, 5
    ]);
    // Empty author list admits any author (repo filter still applies).
    expect(urls(selectAiReviewCandidates(queue, { authorLogins: [], repoPattern: "justracker-*" }, []))).toEqual([
      1, 3, 4, 5
    ]);
    // Several globs separated by comma; author list with a leading @.
    expect(
      urls(
        selectAiReviewCandidates(queue, { authorLogins: ["@CAVANUS"], repoPattern: "jusfy-backend, justracker-stats-*" }, [])
      )
    ).toEqual([2, 3]);
  });

  it("skips drafts", () => {
    const queue = [pr({ number: 1, isDraft: true }), pr({ number: 2 })];
    expect(urls(selectAiReviewCandidates(queue, { authorLogins: [], repoPattern: "" }, []))).toEqual([2]);
  });

  it("skips head sha already attempted", () => {
    const queue = [
      pr({ number: 1, headSha: "abc" }),
      pr({ number: 2, headSha: "def" }),
      pr({ number: 3, headSha: "abc" })
    ];
    const attempted = [
      { prUrl: queue[0].url, headSha: "abc" },
      // PR 2 was attempted on its previous head; the new head is reviewed again.
      { prUrl: queue[1].url, headSha: "abc" },
      // PR 3 finished on "abc" without a verdict — same head still skips.
      { prUrl: queue[2].url, headSha: "abc" }
    ];
    expect(urls(selectAiReviewCandidates(queue, { authorLogins: [], repoPattern: "" }, attempted))).toEqual([2]);
  });

  it("keeps empty headSha as candidate", () => {
    const queue = [pr({ number: 1, headSha: "" }), pr({ number: 2, headSha: "abc" })];
    const attempted = [
      { prUrl: queue[0].url, headSha: "" },
      { prUrl: queue[1].url, headSha: "abc" }
    ];
    // Empty SHA cannot fingerprint — still a candidate even if a finished row exists.
    expect(urls(selectAiReviewCandidates(queue, { authorLogins: [], repoPattern: "" }, attempted))).toEqual([1]);
  });

  it("skips reviewed status when current head was already attempted", () => {
    const queue = [
      pr({ number: 1, myReviewStatus: "reviewed", headSha: "abc" }),
      pr({ number: 2, myReviewStatus: "pending", headSha: "def" })
    ];
    const attempted = [{ prUrl: queue[0].url, headSha: "abc" }];
    expect(urls(selectAiReviewCandidates(queue, { authorLogins: [], repoPattern: "" }, attempted))).toEqual([2]);
  });

  it("re-queues reviewed when head moved past the last AI attempt", () => {
    const queue = [
      pr({ number: 1, myReviewStatus: "reviewed", headSha: "new-sha" }),
      pr({ number: 2, myReviewStatus: "reviewed", headSha: "same" }),
      pr({ number: 3, myReviewStatus: "reviewed", headSha: "" })
    ];
    const attempted = [
      { prUrl: queue[0].url, headSha: "old-sha" },
      { prUrl: queue[1].url, headSha: "same" }
    ];
    // PR 1: approval still "reviewed" but head advanced → revalidate.
    // PR 2: same head already attempted → skip.
    // PR 3: reviewed without head fingerprint → skip (would loop every cycle).
    expect(urls(selectAiReviewCandidates(queue, { authorLogins: [], repoPattern: "" }, attempted))).toEqual([1]);
  });
});
