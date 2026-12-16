import { describe, expect, it } from "vitest";
import { buildReviewerQueue } from "@/modules/prs/lib/reviewer-queue-service";
import type { MonitoredPrRaw } from "@/modules/prs/lib/domain";

function raw(overrides: Partial<MonitoredPrRaw> & Pick<MonitoredPrRaw, "id" | "number" | "title">): MonitoredPrRaw {
  return {
    url: `https://github.com/${overrides.repository ?? "jusfy/jusfy-lawsuit"}/pull/${overrides.number}`,
    repository: "jusfy/jusfy-lawsuit",
    createdAt: "2026-05-20T08:00:00Z",
    authorLogin: "felipegmotta",
    requestedReviewers: [],
    reviews: [],
    ...overrides
  };
}

describe("buildReviewerQueue", () => {
  it("ordena pendente, desatualizada e ja avaliada", () => {
    const items: MonitoredPrRaw[] = [
      {
        id: "1",
        number: 1,
        title: "Z revisada",
        url: "https://github.com/acme/a/pull/1",
        repository: "acme/a",
        createdAt: "2026-05-20T08:00:00Z",
        authorLogin: "autor",
        requestedReviewers: [],
        reviews: [{ login: "rigon", state: "APPROVED", submittedAt: "2026-05-28T10:00:00Z" }]
      },
      {
        id: "2",
        number: 2,
        title: "A pendente",
        url: "https://github.com/acme/a/pull/2",
        repository: "acme/a",
        createdAt: "2026-05-20T08:00:00Z",
        authorLogin: "autor",
        requestedReviewers: ["rigon"],
        reviews: []
      },
      {
        id: "3",
        number: 3,
        title: "M desatualizada",
        url: "https://github.com/acme/a/pull/3",
        repository: "acme/a",
        createdAt: "2026-05-20T08:00:00Z",
        authorLogin: "autor",
        requestedReviewers: ["rigon"],
        reviews: [{ login: "rigon", state: "DISMISSED", submittedAt: "2026-05-28T12:00:00Z" }]
      }
    ];

    const queue = buildReviewerQueue(items, "rigon");
    expect(queue.map((item) => item.title)).toEqual(["A pendente", "M desatualizada", "Z revisada"]);
    expect(queue.map((item) => item.myReviewStatus)).toEqual(["pending", "dismissed", "reviewed"]);
  });

  it("includes by author and repo without personal request", () => {
    const filter = {
      repositories: [{ repository: "jusfy/jusfy-lawsuit", authorLogins: ["felipegmotta"] }]
    };
    const items = [
      raw({
        id: "in",
        number: 611,
        title: "incluida",
        authorLogin: "felipegmotta",
        repository: "jusfy/jusfy-lawsuit",
        requestedReviewers: []
      }),
      raw({
        id: "wrong-author",
        number: 612,
        title: "autor errado",
        authorLogin: "outra-pessoa",
        repository: "jusfy/jusfy-lawsuit",
        requestedReviewers: []
      }),
      raw({
        id: "personal-only",
        number: 1,
        title: "so pedido pessoal",
        authorLogin: "alguem",
        repository: "jusfy/justracker-proxy-v3",
        requestedReviewers: ["emanueljusfy"]
      })
    ];

    const queue = buildReviewerQueue(items, "emanueljusfy", filter);
    expect(queue.map((item) => item.id)).toEqual(["in"]);
  });

  it("omits own PRs", () => {
    const items = [
      raw({
        id: "own",
        number: 10,
        title: "minha",
        authorLogin: "emanueljusfy",
        repository: "jusfy/jusfy-lawsuit"
      }),
      raw({
        id: "theirs",
        number: 11,
        title: "deles",
        authorLogin: "felipegmotta",
        repository: "jusfy/jusfy-lawsuit"
      })
    ];

    const queue = buildReviewerQueue(items, "emanueljusfy", {
      repositories: [
        {
          repository: "jusfy/jusfy-lawsuit",
          authorLogins: ["emanueljusfy", "felipegmotta"]
        }
      ]
    });
    expect(queue.map((item) => item.id)).toEqual(["theirs"]);
  });

  it("pending when included only by author repo filter", () => {
    const filter = {
      repositories: [{ repository: "jusfy/jusfy-lawsuit", authorLogins: ["felipegmotta"] }]
    };
    const items = [
      raw({
        id: "pending-only",
        number: 611,
        title: "sem review meu",
        authorLogin: "felipegmotta",
        repository: "jusfy/jusfy-lawsuit",
        requestedReviewers: [],
        reviews: []
      })
    ];

    const queue = buildReviewerQueue(items, "emanueljusfy", filter);
    expect(queue).toHaveLength(1);
    expect(queue[0]?.myReviewStatus).toBe("pending");
  });

  it("falls back to personal review request when filter empty", () => {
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
        id: "not-requested",
        number: 2,
        title: "nao pedida",
        authorLogin: "felipegmotta",
        repository: "jusfy/jusfy-lawsuit",
        requestedReviewers: []
      })
    ];

    const queue = buildReviewerQueue(items, "emanueljusfy", {
      repositories: []
    });
    expect(queue.map((item) => item.id)).toEqual(["requested"]);
  });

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
