import { describe, expect, it } from "vitest";
import { careAgentResultSchema } from "@/modules/pr-care/lib/agent";
import { buildCareAgentPrompt, toAgentPr } from "@/modules/pr-care/lib/agent-prompt";
import { computeCarePr } from "@/modules/pr-care/lib/pending";
import { saveCareState, updateCareConfig } from "@/modules/pr-care/lib/repository";
import { readPrDecisionLookup } from "@/modules/pr-decisions/lib/cuidar-prs-state";
import { loadPrDecisionsHeader, prDecisionsReviewFromMonitor } from "@/modules/pr-decisions/lib/pr-decisions-header";
import type { MonitoredPr } from "@/modules/prs/lib/domain";
import { withAiReviewTestDb } from "./pr-ai-review-test-db";
import { AUTHOR, NOW, careState, rawPr } from "./pr-care-fixtures";

const REVIEW = "https://github.com/jusfy/jusfy-lawsuit/pull/677#pullrequestreview-6392361039";
const APPROVAL = "https://github.com/jusfy/jusfy-lawsuit/pull/677#pullrequestreview-6394548112";

const detailed = {
  id: "D4",
  what: "O Leo quer confirmação das envs do consumir-prazos em prd.",
  commentSummary: "Leo pediu confirmação das envs em prd antes do merge.",
  concept: "Envs de produção precisam estar provisionadas antes do deploy.",
  projectApplication: "O consumir-prazos valida essas envs na subida.",
  task: "conferir as envs do consumir-prazos em prd",
  title: "Conferir as envs do consumir-prazos em prd",
  blocking: true,
  requestedBy: "leocaldeirajusfy",
  history: [
    { label: "Review 13:38", url: REVIEW, tone: "problem" as const },
    { label: "Aprovação 15:38", url: APPROVAL, tone: "ok" as const }
  ],
  steps: ["Conferir as envs nos pods", "Responder ao Leo"],
  reply: "Envs conferidas em prd.",
  externalAccess: "Conferir em prd, só leitura, se as envs existem."
};

describe("decision item details from the agent", () => {
  it("reads title, blocking, requester, history, steps and reply", () => {
    const parsed = careAgentResultSchema.parse({
      precisa_de_voce: [
        {
          id: "d4",
          o_que: detailed.what,
          resumo_comentario: detailed.commentSummary,
          conceito: detailed.concept,
          aplicacao: detailed.projectApplication,
          fazer: detailed.task,
          tipo: "decisao",
          titulo: ` ${detailed.title} `,
          bloqueante: true,
          pedido_por: "leocaldeirajusfy",
          historico: [
            { rotulo: "Review 13:38", url: REVIEW, tom: "problema" },
            { rotulo: "Aprovação 15:38", url: APPROVAL, tom: "ok" }
          ],
          passos: ["Conferir as envs nos pods", " ", "Responder ao Leo"],
          resposta: "Envs conferidas em prd.",
          acesso_externo: detailed.externalAccess
        }
      ]
    });
    expect(parsed.needsYou).toEqual([{ ...detailed, link: undefined, proposal: undefined, wait: undefined }]);
  });

  it("drops a bad detail without dropping the item", () => {
    const parsed = careAgentResultSchema.parse({
      precisa_de_voce: [
        {
          o_que: "a",
          titulo: 42,
          bloqueante: "sim",
          historico: [
            { rotulo: "ok", url: REVIEW, tom: "inventado" },
            { rotulo: "sem url", url: "" },
            { rotulo: "js", url: "javascript:alert(1)" },
            "lixo"
          ],
          passos: "um passo só",
          resposta: null
        }
      ]
    });
    expect(parsed.needsYou).toHaveLength(1);
    const [item] = parsed.needsYou ?? [];
    expect(item).toMatchObject({ what: "a", title: undefined, blocking: undefined, steps: undefined, reply: undefined });
    expect(item?.history).toEqual([{ label: "ok", url: REVIEW, tone: "neutral" }]);
  });

  it("caps history at 10 and steps at 8", () => {
    const parsed = careAgentResultSchema.parse({
      precisa_de_voce: [
        {
          o_que: "a",
          historico: Array.from({ length: 12 }, (_, index) => ({ rotulo: `R${index}`, url: REVIEW })),
          passos: Array.from({ length: 9 }, (_, index) => `passo ${index}`)
        }
      ]
    });
    const [item] = parsed.needsYou ?? [];
    expect(item?.history).toHaveLength(10);
    expect(item?.history?.[9]?.label).toBe("R9");
    expect(item?.steps).toHaveLength(8);
  });

  it("asks the agent for every detail in the result file", () => {
    const pr = computeCarePr(rawPr(), careState(), AUTHOR, NOW);
    const prompt = buildCareAgentPrompt({
      pr,
      card: null,
      paths: { reposRoot: "/r", workDir: "/w", resultFile: "/w/r.json", baseUrl: "http://app" }
    });
    for (const field of ["titulo", "bloqueante", "pedido_por", "historico", "passos", "resposta", "acesso_externo"]) {
      expect(prompt).toContain(`"${field}":`);
      expect(prompt).toContain(`- \`${field}\`:`);
    }
    expect(prompt).toContain('"tom":"neutro|problema|ok"');
  });

  it("hands stored details back to the agent so the next round keeps them", () => {
    const state = careState({
      "jusfy-lawsuit-front#256": {
        threads: {},
        conversation: {},
        decisions: { items: [detailed], since: "2026-12-15T12:30:25Z", remindedOn: "2026-12-15", lastId: 4 }
      }
    });
    const pr = computeCarePr(rawPr(), state, AUTHOR, NOW);
    const [item] = toAgentPr(pr).decisoes as Array<Record<string, unknown>>;
    expect(item).toMatchObject({
      id: "D4",
      tipo: "decisao",
      titulo: detailed.title,
      resumo_comentario: detailed.commentSummary,
      conceito: detailed.concept,
      aplicacao: detailed.projectApplication,
      bloqueante: true,
      pedido_por: "leocaldeirajusfy",
      historico: [
        { rotulo: "Review 13:38", url: REVIEW, tom: "problema" },
        { rotulo: "Aprovação 15:38", url: APPROVAL, tom: "ok" }
      ],
      passos: detailed.steps,
      resposta: detailed.reply,
      acesso_externo: detailed.externalAccess
    });
    const reparsed = careAgentResultSchema.parse({ precisa_de_voce: [{ ...item, o_que: detailed.what }] });
    expect(reparsed.needsYou?.[0]).toMatchObject({ history: detailed.history, steps: detailed.steps });
  });
});

describe("decision lookup for the page", () => {
  it("carries the details from the PR care state", async () => {
    await withAiReviewTestDb(async () => {
      await updateCareConfig({ legacyImportedAt: NOW });
      const unsafe = { ...detailed, history: [...detailed.history, { label: "x", url: "javascript:alert(1)", tone: "ok" as const }] };
      await saveCareState(
        careState({
          "jusfy-lawsuit#677": {
            threads: {},
            conversation: {},
            decisions: { items: [unsafe], since: null, remindedOn: null, lastId: 4 }
          }
        })
      );
      const lookup = await readPrDecisionLookup("jusfy-lawsuit", 677);
      expect(lookup.items).toEqual([
        expect.objectContaining({
          id: "D4",
          o_que: detailed.what,
          title: detailed.title,
          blocking: true,
          requestedBy: "leocaldeirajusfy",
          history: detailed.history,
          steps: detailed.steps,
          reply: detailed.reply,
          externalAccess: detailed.externalAccess
        })
      ]);
    });
  });
});

function monitored(overrides: Partial<MonitoredPr>): MonitoredPr {
  return {
    id: "1",
    number: 677,
    title: "feat(service): rota de bots",
    url: "https://github.com/jusfy/jusfy-lawsuit/pull/677",
    repository: "jusfy/jusfy-lawsuit",
    createdAt: "2026-12-15T10:00:00Z",
    avaliou: [],
    naoAvaliou: [],
    semReviewersSolicitados: false,
    aprovou: ["leocaldeirajusfy"],
    solicitouAlteracoes: [],
    pendente: [],
    requestedReviewersCount: 1,
    statusGeral: "approved",
    ...overrides
  };
}

describe("loadPrDecisionsHeader", () => {
  it("reads title and review from the monitor cache and sha from the care state", async () => {
    const header = await loadPrDecisionsHeader("jusfy-lawsuit", 677, {
      loadMonitor: async () => ({ data: [monitored({ number: 1 }), monitored({})] }),
      loadCareState: async (key) => (key === "jusfy-lawsuit#677" ? { sha: "880b67de1234" } : null)
    });
    expect(header).toEqual({
      title: "feat(service): rota de bots",
      review: { state: "approved", by: ["leocaldeirajusfy"] },
      sha: "880b67de1234"
    });
  });

  it("matches a cache entry without the owner and maps changes requested", async () => {
    const header = await loadPrDecisionsHeader("jusfy-lawsuit", 677, {
      loadMonitor: async () => ({
        data: [monitored({ repository: "jusfy-lawsuit", statusGeral: "changes_requested", solicitouAlteracoes: ["leo"] })]
      }),
      loadCareState: async () => null
    });
    expect(header.review).toEqual({ state: "changes_requested", by: ["leo"] });
  });

  it("shows who approved even when nobody is left pending", () => {
    expect(
      prDecisionsReviewFromMonitor(monitored({ statusGeral: "no_reviewers", aprovou: ["leo"], pendente: [] }))
    ).toEqual({ state: "approved", by: ["leo"] });
    expect(
      prDecisionsReviewFromMonitor(monitored({ aprovou: ["leo"], solicitouAlteracoes: ["ana"] }))
    ).toEqual({ state: "changes_requested", by: ["ana"] });
    expect(prDecisionsReviewFromMonitor(monitored({ aprovou: [], pendente: ["ana"] }))).toEqual({
      state: "pending_review",
      by: ["ana"]
    });
    expect(prDecisionsReviewFromMonitor(monitored({ aprovou: [], statusGeral: "approved" }))).toEqual({
      state: "no_reviewers"
    });
  });

  it("falls back to nulls when the caches fail or miss the PR", async () => {
    const header = await loadPrDecisionsHeader("jusfy-lawsuit", 677, {
      loadMonitor: async () => {
        throw new Error("db down");
      },
      loadCareState: async () => {
        throw new Error("db down");
      }
    });
    expect(header).toEqual({ title: null, review: null, sha: null });
  });
});
