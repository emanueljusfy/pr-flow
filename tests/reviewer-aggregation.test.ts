import { describe, expect, it } from "vitest";
import { prDecisionsReviewFromMonitor } from "@/modules/pr-decisions/lib/pr-decisions-header";
import { aggregateReviewerStatus } from "@/modules/prs/lib/reviewer-aggregation";
import type { MonitoredPrRaw } from "@/modules/prs/lib/domain";

const basePr: MonitoredPrRaw = {
  id: "pr_1",
  number: 42,
  title: "feat: improve monitor",
  url: "https://github.com/acme/demo/pull/42",
  repository: "acme/demo",
  createdAt: "2026-05-28T10:00:00Z",
  requestedReviewers: ["ana", "bruno", "carla"],
  reviews: []
};

describe("aggregateReviewerStatus", () => {
  it("classifica reviewers solicitados entre avaliou e nao avaliou", () => {
    const result = aggregateReviewerStatus({
      ...basePr,
      reviews: [{ login: "ana", state: "COMMENTED", submittedAt: "2026-05-28T11:00:00Z" }]
    });

    expect(result.avaliou).toEqual(["ana"]);
    expect(result.naoAvaliou).toEqual(["bruno", "carla"]);
  });

  it("considera o ultimo review por reviewer como estado final", () => {
    const result = aggregateReviewerStatus({
      ...basePr,
      requestedReviewers: ["ana"],
      reviews: [
        { login: "ana", state: "CHANGES_REQUESTED", submittedAt: "2026-05-28T09:00:00Z" },
        { login: "ana", state: "APPROVED", submittedAt: "2026-05-28T10:00:00Z" }
      ]
    });

    expect(result.avaliou).toEqual(["ana"]);
    expect(result.naoAvaliou).toEqual([]);
    expect(result.aprovou).toEqual(["ana"]);
    expect(result.solicitouAlteracoes).toEqual([]);
  });

  it("classifica changes requested no status geral e na lista de quem pediu alteracoes", () => {
    const result = aggregateReviewerStatus({
      ...basePr,
      requestedReviewers: ["ana", "bruno"],
      reviews: [
        { login: "ana", state: "CHANGES_REQUESTED", submittedAt: "2026-05-28T10:00:00Z" },
        { login: "bruno", state: "APPROVED", submittedAt: "2026-05-28T10:01:00Z" }
      ]
    });

    expect(result.solicitouAlteracoes).toEqual(["ana"]);
    expect(result.aprovou).toEqual(["bruno"]);
    expect(result.pendente).toEqual([]);
    expect(result.statusGeral).toBe("changes_requested");
    expect(result.readyToMerge).toBe(false);
  });

  it("ignora review de usuario fora da lista de requested reviewers", () => {
    const result = aggregateReviewerStatus({
      ...basePr,
      requestedReviewers: ["ana"],
      reviews: [{ login: "zoe", state: "APPROVED", submittedAt: "2026-05-28T10:00:00Z" }]
    });

    expect(result.avaliou).toEqual(["zoe"]);
    expect(result.naoAvaliou).toEqual(["ana"]);
  });

  it("mantem pr sem requested reviewers com indicador claro", () => {
    const result = aggregateReviewerStatus({
      ...basePr,
      requestedReviewers: [],
      reviews: [{ login: "ana", state: "APPROVED", submittedAt: "2026-05-28T10:00:00Z" }]
    });

    expect(result.semReviewersSolicitados).toBe(true);
    expect(result.avaliou).toEqual(["ana"]);
    expect(result.naoAvaliou).toEqual([]);
  });

  it("considera revisada quando a maioria dos solicitados ja avaliou", () => {
    const result = aggregateReviewerStatus({
      ...basePr,
      requestedReviewers: ["ana", "bruno", "carla"],
      reviews: [
        { login: "ana", state: "APPROVED", submittedAt: "2026-05-28T10:00:00Z" },
        { login: "bruno", state: "COMMENTED", submittedAt: "2026-05-28T10:01:00Z" }
      ]
    });

    expect(result.pendente).toEqual(["carla"]);
    expect(result.statusGeral).toBe("approved");
  });

  it("considera pronta para merge quando maioria avaliou e nao ha conflito", () => {
    const result = aggregateReviewerStatus({
      ...basePr,
      hasConflicts: false,
      requestedReviewers: ["ana", "bruno", "carla"],
      reviews: [
        { login: "ana", state: "APPROVED", submittedAt: "2026-05-28T10:00:00Z" },
        { login: "bruno", state: "COMMENTED", submittedAt: "2026-05-28T10:01:00Z" }
      ]
    });

    expect(result.statusGeral).toBe("approved");
    expect(result.readyToMerge).toBe(true);
  });

  it("nao considera pronta para merge quando ha comentarios nao resolvidos", () => {
    const result = aggregateReviewerStatus({
      ...basePr,
      hasUnresolvedComments: true,
      requestedReviewers: ["ana", "bruno", "carla", "diana", "eduardo", "flavia", "gustavo"],
      reviews: [
        { login: "ana", state: "APPROVED", submittedAt: "2026-05-28T10:00:00Z" },
        { login: "bruno", state: "APPROVED", submittedAt: "2026-05-28T10:01:00Z" },
        { login: "carla", state: "APPROVED", submittedAt: "2026-05-28T10:02:00Z" },
        { login: "diana", state: "APPROVED", submittedAt: "2026-05-28T10:03:00Z" },
        { login: "eduardo", state: "APPROVED", submittedAt: "2026-05-28T10:04:00Z" }
      ]
    });

    expect(result.readyToMerge).toBe(false);
    expect(result.pendente).toEqual(["flavia", "gustavo"]);
  });

  it("considera pronta para merge com maioria revisada sem impedimentos", () => {
    const result = aggregateReviewerStatus({
      ...basePr,
      hasConflicts: false,
      hasUnresolvedComments: false,
      requestedReviewers: ["ana", "bruno", "carla", "diana", "eduardo", "flavia", "gustavo"],
      reviews: [
        { login: "ana", state: "APPROVED", submittedAt: "2026-05-28T10:00:00Z" },
        { login: "bruno", state: "COMMENTED", submittedAt: "2026-05-28T10:01:00Z" },
        { login: "carla", state: "APPROVED", submittedAt: "2026-05-28T10:02:00Z" },
        { login: "diana", state: "APPROVED", submittedAt: "2026-05-28T10:03:00Z" },
        { login: "eduardo", state: "COMMENTED", submittedAt: "2026-05-28T10:04:00Z" }
      ]
    });

    expect(result.readyToMerge).toBe(true);
    expect(result.statusGeral).toBe("approved");
    expect(result.pendente).toEqual(["flavia", "gustavo"]);
  });

  it("considera pronta quando reviewRequests traz so pendentes e maioria ja revisou", () => {
    const result = aggregateReviewerStatus({
      ...basePr,
      hasConflicts: false,
      hasUnresolvedComments: false,
      requestedReviewers: ["flavia", "gustavo"],
      reviews: [
        { login: "ana", state: "APPROVED", submittedAt: "2026-05-28T10:00:00Z" },
        { login: "bruno", state: "APPROVED", submittedAt: "2026-05-28T10:01:00Z" },
        { login: "carla", state: "APPROVED", submittedAt: "2026-05-28T10:02:00Z" },
        { login: "diana", state: "APPROVED", submittedAt: "2026-05-28T10:03:00Z" },
        { login: "eduardo", state: "APPROVED", submittedAt: "2026-05-28T10:04:00Z" }
      ]
    });

    expect(result.requestedReviewersCount).toBe(7);
    expect(result.pendente).toEqual(["flavia", "gustavo"]);
    expect(result.readyToMerge).toBe(true);
    expect(result.statusGeral).toBe("approved");
  });

  it("nao considera pronta para merge quando ha conflito mesmo com maioria revisada", () => {
    const result = aggregateReviewerStatus({
      ...basePr,
      hasConflicts: true,
      requestedReviewers: ["ana", "bruno", "carla"],
      reviews: [
        { login: "ana", state: "APPROVED", submittedAt: "2026-05-28T10:00:00Z" },
        { login: "bruno", state: "COMMENTED", submittedAt: "2026-05-28T10:01:00Z" }
      ]
    });

    expect(result.readyToMerge).toBe(false);
    expect(result.statusGeral).toBe("approved");
  });

  it("treats a reviewer whose approval was dismissed as pending, even after later comments", () => {
    const result = aggregateReviewerStatus({
      ...basePr,
      requestedReviewers: ["jairo"],
      reviews: [
        { login: "ana", state: "APPROVED", submittedAt: "2026-05-28T10:00:00Z" },
        { login: "felipe", state: "DISMISSED", submittedAt: "2026-05-28T10:05:00Z" },
        { login: "felipe", state: "COMMENTED", submittedAt: "2026-05-28T12:00:00Z" }
      ]
    });

    expect(result.dismissed).toEqual(["felipe"]);
    expect(result.pendente).toEqual(expect.arrayContaining(["jairo", "felipe"]));
    expect(result.aprovou).toEqual(["ana"]);
    expect(result.readyToMerge).toBe(false);
  });

  it("does not flag a reviewer who approved again after the dismissal", () => {
    const result = aggregateReviewerStatus({
      ...basePr,
      requestedReviewers: [],
      reviews: [
        { login: "felipe", state: "DISMISSED", submittedAt: "2026-05-28T10:00:00Z" },
        { login: "felipe", state: "APPROVED", submittedAt: "2026-05-28T11:00:00Z" }
      ]
    });

    expect(result.dismissed).toEqual([]);
    expect(result.aprovou).toEqual(["felipe"]);
  });
});

function blockingMonitorPr(overrides: Partial<MonitoredPrRaw> = {}): MonitoredPrRaw {
  return {
    id: "pr_117",
    number: 117,
    title: "FT-6201",
    url: "https://github.com/jusfy/customer-management-service/pull/117",
    repository: "jusfy/customer-management-service",
    createdAt: "2026-12-18T10:00:00Z",
    authorLogin: "emanueljusfy",
    hasConflicts: false,
    hasUnresolvedComments: false,
    requestedReviewers: [],
    reviews: [],
    ...overrides
  };
}

const leoBlockingReview = {
  login: "leocaldeirajusfy",
  state: "COMMENTED" as const,
  submittedAt: "2026-12-18T13:51:00Z",
  body: "🔴 Bloqueante"
};

describe("blocking commented reviews", () => {
  it("blocking comment blocks merge", () => {
    const result = aggregateReviewerStatus(
      blockingMonitorPr({
        reviews: [leoBlockingReview]
      })
    );

    expect(result.solicitouAlteracoes).toEqual(["leocaldeirajusfy"]);
    expect(result.aprovou).toEqual([]);
    expect(result.pendente).toEqual([]);
    expect(result.readyToMerge).toBe(false);
    expect(result.statusGeral).toBe("changes_requested");
    expect(prDecisionsReviewFromMonitor(result)).toEqual({
      state: "changes_requested",
      by: ["leocaldeirajusfy"]
    });
  });

  it("later approval clears block", () => {
    const result = aggregateReviewerStatus(
      blockingMonitorPr({
        reviews: [
          leoBlockingReview,
          {
            login: "leocaldeirajusfy",
            state: "APPROVED",
            submittedAt: "2026-12-18T16:00:00Z",
            body: "🔴 Bloqueante"
          }
        ]
      })
    );

    expect(result.aprovou).toEqual(["leocaldeirajusfy"]);
    expect(result.solicitouAlteracoes).toEqual([]);
    expect(result.pendente).toEqual([]);
    expect(result.readyToMerge).toBe(true);
    expect(result.statusGeral).toBe("approved");
  });

  it("later non-blocking comment clears block", () => {
    const result = aggregateReviewerStatus(
      blockingMonitorPr({
        reviews: [
          leoBlockingReview,
          {
            login: "leocaldeirajusfy",
            state: "COMMENTED",
            submittedAt: "2026-12-18T16:00:00Z",
            body: "✅ Resolvido\n⚠️ Não bloqueia"
          }
        ]
      })
    );

    expect(result.solicitouAlteracoes).toEqual([]);
    expect(result.pendente).toEqual([]);
    expect(result.readyToMerge).toBe(true);
    expect(result.statusGeral).toBe("approved");
  });

  it("empty reply keeps standing review", () => {
    const blockedThenEmpty = aggregateReviewerStatus(
      blockingMonitorPr({
        reviews: [
          leoBlockingReview,
          {
            login: "leocaldeirajusfy",
            state: "COMMENTED",
            submittedAt: "2026-12-18T16:00:00Z",
            body: ""
          }
        ]
      })
    );
    const blockedThenWhitespace = aggregateReviewerStatus(
      blockingMonitorPr({
        reviews: [
          leoBlockingReview,
          {
            login: "leocaldeirajusfy",
            state: "COMMENTED",
            submittedAt: "2026-12-18T16:00:00Z",
            body: " \t "
          }
        ]
      })
    );
    const approvedThenEmpty = aggregateReviewerStatus(
      blockingMonitorPr({
        reviews: [
          {
            login: "leocaldeirajusfy",
            state: "APPROVED",
            submittedAt: "2026-12-18T13:51:00Z",
            body: "aprovado"
          },
          {
            login: "leocaldeirajusfy",
            state: "COMMENTED",
            submittedAt: "2026-12-18T16:00:00Z",
            body: ""
          }
        ]
      })
    );
    const approvedThenWhitespace = aggregateReviewerStatus(
      blockingMonitorPr({
        reviews: [
          {
            login: "leocaldeirajusfy",
            state: "APPROVED",
            submittedAt: "2026-12-18T13:51:00Z",
            body: "aprovado"
          },
          {
            login: "leocaldeirajusfy",
            state: "COMMENTED",
            submittedAt: "2026-12-18T16:00:00Z",
            body: " \t "
          }
        ]
      })
    );

    expect(blockedThenEmpty.solicitouAlteracoes).toEqual(["leocaldeirajusfy"]);
    expect(blockedThenWhitespace.solicitouAlteracoes).toEqual(["leocaldeirajusfy"]);
    expect(approvedThenEmpty.aprovou).toEqual(["leocaldeirajusfy"]);
    expect(approvedThenEmpty.solicitouAlteracoes).toEqual([]);
    expect(approvedThenWhitespace.aprovou).toEqual(["leocaldeirajusfy"]);
    expect(approvedThenWhitespace.solicitouAlteracoes).toEqual([]);

    const soleEmpty = aggregateReviewerStatus(
      blockingMonitorPr({
        requestedReviewers: ["ana"],
        reviews: [{ login: "ana", state: "COMMENTED", body: "", submittedAt: "2026-12-18T13:00:00Z" }]
      })
    );
    expect(soleEmpty.avaliou).toEqual(["ana"]);
    expect(soleEmpty.pendente).toEqual([]);
  });

  it("missing body is not blocking", () => {
    const result = aggregateReviewerStatus(
      blockingMonitorPr({
        requestedReviewers: ["leocaldeirajusfy"],
        reviews: [
          {
            login: "leocaldeirajusfy",
            state: "COMMENTED",
            submittedAt: "2026-12-18T13:51:00Z"
          }
        ]
      })
    );

    expect(result.solicitouAlteracoes).toEqual([]);
    expect(result.aprovou).toEqual([]);
    expect(result.readyToMerge).toBe(true);
    expect(result.statusGeral).toBe("approved");
  });

  it("missing body keeps latest by time", () => {
    const result = aggregateReviewerStatus(
      blockingMonitorPr({
        requestedReviewers: ["ana"],
        reviews: [
          { login: "ana", state: "CHANGES_REQUESTED", submittedAt: "2026-12-18T13:00:00Z" },
          { login: "ana", state: "COMMENTED", submittedAt: "2026-12-18T14:00:00Z" }
        ]
      })
    );

    expect(result.solicitouAlteracoes).toEqual([]);
  });

  it("empty decision review still counts", () => {
    const changes = aggregateReviewerStatus(
      blockingMonitorPr({
        requestedReviewers: ["ana"],
        reviews: [
          {
            login: "ana",
            state: "CHANGES_REQUESTED",
            body: "",
            submittedAt: "2026-12-18T13:00:00Z"
          }
        ]
      })
    );
    const approved = aggregateReviewerStatus(
      blockingMonitorPr({
        requestedReviewers: ["ana"],
        reviews: [
          {
            login: "ana",
            state: "APPROVED",
            body: "",
            submittedAt: "2026-12-18T13:00:00Z"
          }
        ]
      })
    );

    expect(changes.solicitouAlteracoes).toEqual(["ana"]);
    expect(approved.aprovou).toEqual(["ana"]);
    expect(approved.solicitouAlteracoes).toEqual([]);
  });

  it("empty reply keeps dismissal", () => {
    const result = aggregateReviewerStatus(
      blockingMonitorPr({
        requestedReviewers: ["felipe"],
        reviews: [
          { login: "felipe", state: "DISMISSED", submittedAt: "2026-12-18T13:00:00Z" },
          { login: "felipe", state: "COMMENTED", submittedAt: "2026-12-18T14:00:00Z", body: "" }
        ]
      })
    );

    expect(result.dismissed).toEqual(["felipe"]);
    expect(result.pendente).toEqual(["felipe"]);
    expect(result.solicitouAlteracoes).toEqual([]);
  });

  it("blocking comment replaces dismissal", () => {
    const result = aggregateReviewerStatus(
      blockingMonitorPr({
        requestedReviewers: ["felipe"],
        reviews: [
          { login: "felipe", state: "DISMISSED", submittedAt: "2026-12-18T13:00:00Z" },
          { login: "felipe", state: "COMMENTED", submittedAt: "2026-12-18T14:00:00Z", body: "🔴 Bloqueante" }
        ]
      })
    );

    expect(result.solicitouAlteracoes).toEqual(["felipe"]);
    expect(result.dismissed).toEqual([]);
    expect(result.pendente).toEqual([]);
    expect(result.readyToMerge).toBe(false);
  });

  it("cleared block restores dismissal", () => {
    const result = aggregateReviewerStatus(
      blockingMonitorPr({
        requestedReviewers: ["felipe"],
        reviews: [
          { login: "felipe", state: "DISMISSED", submittedAt: "2026-12-18T13:00:00Z" },
          { login: "felipe", state: "COMMENTED", submittedAt: "2026-12-18T14:00:00Z", body: "🔴 Bloqueante" },
          { login: "felipe", state: "COMMENTED", submittedAt: "2026-12-18T15:00:00Z", body: "✅ Resolvido" }
        ]
      })
    );

    expect(result.dismissed).toEqual(["felipe"]);
    expect(result.pendente).toEqual(["felipe"]);
    expect(result.readyToMerge).toBe(false);
  });
});
