import { describe, expect, it } from "vitest";
import type { CareResult } from "@/modules/pr-care/lib/domain";
import { careFeedbackPending } from "@/modules/pr-care/lib/domain";
import { buildCareAgentPrompt } from "@/modules/pr-care/lib/agent-prompt";
import { buildCareCollection, computeCarePr } from "@/modules/pr-care/lib/pending";
import { applyCareRound } from "@/modules/pr-care/lib/record";
import {
  AUTHOR,
  FEEDBACK_AT,
  KEY,
  NOW,
  OLD_AT,
  agentPaths,
  draft,
  feedback,
  manualItem,
  rawPr,
  stateWith
} from "./pr-care-manual-fixtures";

function result(needsYou: CareResult["needsYou"]): CareResult {
  return { key: KEY, threads: {}, commits: [], pushed: false, needsYou, waiting: "", summary: "" };
}

function roundWith(state: ReturnType<typeof stateWith>, needsYou: CareResult["needsYou"]) {
  const collection = buildCareCollection([rawPr()], state, AUTHOR, NOW);
  return applyCareRound({
    state,
    collection,
    lanesChecked: false,
    now: NOW,
    results: new Map([[KEY, result(needsYou)]])
  });
}

describe("care manual draft", () => {
  it("carries retorno and retorno_manual while the draft is behind", () => {
    const pr = computeCarePr(rawPr(), stateWith([manualItem({ feedback: feedback("ANALYZE ok: 12 tabelas") })]), AUTHOR, NOW);
    expect(pr.pending).toContain("manual_feedback");
    const prompt = buildCareAgentPrompt({ pr, card: null, paths: agentPaths });
    expect(prompt).toContain("retorno_manual");
    expect(prompt).toContain("ANALYZE ok: 12 tabelas");
  });

  it("marks manual_feedback pending for the next round", () => {
    const withoutDraft = computeCarePr(rawPr(), stateWith([manualItem({ feedback: feedback() })]), AUTHOR, NOW);
    expect(withoutDraft.pending).toContain("manual_feedback");

    const answered = computeCarePr(
      rawPr(),
      stateWith([manualItem({ feedback: feedback(), draft: draft() })]),
      AUTHOR,
      NOW
    );
    expect(answered.pending).not.toContain("manual_feedback");

    const applying = computeCarePr(
      rawPr(),
      stateWith([manualItem({ feedback: feedback() })], {
        applying: { ids: ["D1"], source: "feedback", startedAt: NOW.toISOString() }
      }),
      AUTHOR,
      NOW
    );
    expect(applying.pending).not.toContain("manual_feedback");
  });

  it("stores a ready draft tied to the feedback it answers", () => {
    const item = manualItem({ feedback: feedback() });
    const next = roundWith(stateWith([item]), [
      {
        id: "D1",
        what: "Rodar ANALYZE antes de subir a PR",
        manual: true,
        link: item.link,
        draft: { text: "Rodei o ANALYZE no stg: 12 tabelas.", status: "ready" }
      }
    ]);
    const stored = next.prs[KEY]?.decisions?.items[0];
    expect(stored).toMatchObject({
      id: "D1",
      manual: true,
      feedback: { text: "ANALYZE concluído: 12 tabelas", source: "owner", at: FEEDBACK_AT },
      draft: { text: "Rodei o ANALYZE no stg: 12 tabelas.", status: "ready", feedbackAt: FEEDBACK_AT, at: NOW.toISOString() }
    });
    expect(careFeedbackPending(stored!)).toBe(false);
  });

  it("stores a missing draft and keeps the item open", () => {
    const item = manualItem({ feedback: feedback("só o cabeçalho do EXPLAIN") });
    const next = roundWith(stateWith([item]), [
      {
        id: "D1",
        what: "Falta a saída completa do EXPLAIN",
        manual: true,
        link: item.link,
        draft: { text: "Falta a linha de custo do plano.", status: "missing" }
      }
    ]);
    const stored = next.prs[KEY]?.decisions?.items;
    expect(stored).toHaveLength(1);
    expect(stored?.[0]).toMatchObject({
      what: "Falta a saída completa do EXPLAIN",
      draft: { text: "Falta a linha de custo do plano.", status: "missing", feedbackAt: FEEDBACK_AT }
    });
  });

  it("does not reopen a settled item repeated by a round that read the PR earlier", () => {
    const earlier = stateWith([manualItem()]);
    const collection = buildCareCollection([rawPr()], earlier, AUTHOR, NOW);
    const fresh = stateWith([], {
      settled: [
        {
          id: "D1",
          action: "done",
          what: "Rodar ANALYZE antes de subir a PR",
          link: manualItem().link,
          commentUrl: "https://github.com/jusfy/jusfy-lawsuit-front/pull/256#discussion_r101",
          at: OLD_AT
        }
      ],
      lastDecisionId: 1
    });
    const next = applyCareRound({
      state: fresh,
      collection,
      lanesChecked: false,
      now: NOW,
      results: new Map([[KEY, result([{ id: "D1", what: "Rodar ANALYZE antes de subir a PR", manual: true, link: manualItem().link }])]])
    });
    expect(next.prs[KEY]?.decisions?.items ?? []).toEqual([]);
  });
});
