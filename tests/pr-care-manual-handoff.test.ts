import { describe, expect, it } from "vitest";
import { buildManualHandoffPrompt } from "@/modules/pr-care/lib/manual-handoff";
import { PR_URL, REPO, THREAD_LINK, runbook } from "./pr-care-manual-fixtures";

const BASE_URL = "http://localhost:3847";

function prompt(env: "stg" | "prd") {
  return buildManualHandoffPrompt({
    repo: REPO,
    pr: 256,
    prUrl: PR_URL,
    baseUrl: BASE_URL,
    item: {
      id: "D1",
      what: "Rodar ANALYZE antes de subir a PR",
      task: "Rodar ANALYZE no banco",
      link: THREAD_LINK,
      requestedBy: "leocaldeirajusfy",
      runbook: { ...runbook, env }
    }
  });
}

describe("buildManualHandoffPrompt", () => {
  it("carries PR, item, requester, comment link and runbook", () => {
    const text = prompt("stg");
    expect(text).toContain(`jusfy/${REPO}#256 ${PR_URL}`);
    expect(text).toContain("Item: D1 — Rodar ANALYZE no banco");
    expect(text).toContain("Pedido por: leocaldeirajusfy");
    expect(text).toContain(`Comentário do revisor: ${THREAD_LINK}`);
    expect(text).toContain("Objetivo: atualizar as estatísticas do banco");
    expect(text).toContain("Onde roda: stg");
    expect(text).toContain("1. psql -c 'ANALYZE lawsuit.processos'");
    expect(text).toContain("Saída esperada: ANALYZE concluído sem erro");
  });

  it("publishes back with the literal repo, pr and id", () => {
    const text = prompt("stg");
    expect(text).toContain(`curl -s -X POST ${BASE_URL}/api/prs/care/actions/feedback`);
    expect(text).toContain(`"repo":"${REPO}","pr":256,"id":"D1"`);
    expect(text).toContain("submit_pr_care_feedback");
    expect(text).toContain("Não comente no PR");
  });

  it("adds the read-only rule only for prd", () => {
    expect(prompt("prd")).toContain("Ambiente prd: só leitura");
    expect(prompt("stg")).not.toContain("Ambiente prd: só leitura");
  });
});
