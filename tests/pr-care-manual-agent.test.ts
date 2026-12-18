import { describe, expect, it } from "vitest";
import { careAgentResultSchema } from "@/modules/pr-care/lib/agent";
import { buildCareAgentPrompt } from "@/modules/pr-care/lib/agent-prompt";
import { computeCarePr } from "@/modules/pr-care/lib/pending";
import { AUTHOR, NOW, agentPaths, manualItem, rawPr, stateWith, feedback } from "./pr-care-manual-fixtures";

describe("care manual agent contract", () => {
  it("maps roteiro to a runbook", () => {
    const steps = ["", "psql -c 'ANALYZE x'", ...Array.from({ length: 8 }, (_, index) => `passo ${index}`)];
    const parsed = careAgentResultSchema.parse({
      precisa_de_voce: [
        {
          o_que: "rodar ANALYZE",
          tipo: "manual",
          fazer: "rodar",
          roteiro: { objetivo: "atualizar estatisticas", ambiente: "stg", passos: steps, saida_esperada: "ANALYZE", retorno: "saida" }
        },
        { o_que: "outro", tipo: "manual", roteiro: { objetivo: "x", ambiente: "banco", passos: ["a"] } }
      ]
    });
    const [first, second] = parsed.needsYou ?? [];
    expect(first?.runbook?.env).toBe("stg");
    expect(first?.runbook?.goal).toBe("atualizar estatisticas");
    expect(first?.runbook?.steps).toHaveLength(8);
    expect(first?.runbook?.steps).not.toContain("");
    expect(first?.runbook?.steps[0]).toBe("psql -c 'ANALYZE x'");
    expect(first?.runbook?.expected).toBe("ANALYZE");
    expect(first?.runbook?.feedbackAsk).toBe("saida");
    expect(second?.runbook?.env).toBe("other");
  });

  it("drops roteiro on decisao and espera items", () => {
    const roteiro = { objetivo: "x", ambiente: "dev", passos: ["a"] };
    const parsed = careAgentResultSchema.parse({
      precisa_de_voce: [
        { o_que: "decide", tipo: "decisao", roteiro },
        { o_que: "espera", tipo: "espera", roteiro }
      ]
    });
    expect(parsed.needsYou?.map((item) => item.runbook)).toEqual([undefined, undefined]);
  });

  it("requires roteiro on every manual item", () => {
    const pr = computeCarePr(rawPr(), stateWith([manualItem()]), AUTHOR, NOW);
    const prompt = buildCareAgentPrompt({ pr, card: null, paths: agentPaths });
    expect(prompt).toContain("`roteiro` é obrigatório em todo item `manual`");
    expect(prompt).toContain("`passos` com os comandos literais");
  });

  it("forbids posting for a retorno and allows a new decisao", () => {
    const pr = computeCarePr(rawPr(), stateWith([manualItem({ feedback: feedback() })]), AUTHOR, NOW);
    const prompt = buildCareAgentPrompt({ pr, card: null, paths: agentPaths });
    expect(prompt).toContain("Não comentar no PR, não resolver thread");
    expect(prompt).toContain("abrir um item `decisao` novo");
  });
});
