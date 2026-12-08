import type { AiReviewPr } from "@/modules/pr-ai-review/lib/domain";

export const AI_REVIEW_REQUIRED_PLACEHOLDER = "{{pr_url}}";

export const DEFAULT_AI_REVIEW_PROMPT_TEMPLATE = `Revise a PR {{pr_url}} ({{repository}}#{{number}} — "{{title}}", autor @{{author}}, head {{head_sha}}) com um review leve.

- Escopo: só correção (bugs, invariantes quebradas, caminhos de falha) e segurança explorável introduzida por este diff. Sem structure/maintainability, sem AI-slop, sem research externo obrigatório, sem lint/typecheck/testes locais, sem gate scripts.
- Se a PR só altera markdown/docs/.context sem código de app: poste APPROVE via post_review.py (sem achados). Não pule.
- Ignore o status de CI/checks da PR (vermelho ou verde). Isso fica a cargo do dono da PR. Não bloqueie APPROVE por CI falhando e não comente falhas de pipeline. Avalie apenas o código.
- Formato: TL;DR curto (2–3 frases) e no máximo 3 achados. Prefira poucos comentários de alta convicção.
- Publique uma review consolidada no GitHub (post_review.py se existir no ambiente; senão gh api). Não só relate no chat.
- Veredito: 🔴 → REQUEST_CHANGES; zero 🔴 e zero 🟠 → APPROVE; senão → COMMENT.
- Idioma pt-BR; tokens APPROVE/COMMENT/REQUEST_CHANGES em inglês.
- Se o head {{head_sha}} for diferente da última review publicada ({{last_reviewed_sha}}), publique de novo. O GitHub reescreve o commit_id da review antiga para o head novo: isso não é "nada foi commitado". Se o diff de código não mudou (ex.: só merge da base), APPROVE. Se o código mudou, use o veredito normal (zero 🔴 e zero 🟠 → APPROVE). Diff novo sozinho não impede APPROVE. Não pule.
- Resposta final: uma linha com o veredito, uma frase de justificativa e a URL da review. Sem ensaio longo.`;

export function hasRequiredPlaceholder(template: string): boolean {
  return template.includes(AI_REVIEW_REQUIRED_PLACEHOLDER);
}

/** Replaces every `{{placeholder}}` with the PR value; unknown placeholders stay as written. */
export function renderAiReviewPrompt(template: string, pr: AiReviewPr): string {
  const values: Record<string, string> = {
    pr_url: pr.url,
    repository: pr.repository,
    number: String(pr.number),
    title: pr.title,
    author: pr.authorLogin,
    head_sha: pr.headSha,
    last_reviewed_sha: pr.lastReviewedSha?.trim() || "nenhuma",
    last_reviewed_at: pr.lastReviewedAt?.trim() || "nenhuma"
  };
  const rendered = template.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (match, key: string) =>
    Object.prototype.hasOwnProperty.call(values, key) ? values[key] : match
  );
  return `${rendered}\n\n${headMoveInstruction(pr)}`;
}

/**
 * Appended to every prompt, including a custom template. States the SHAs the
 * app recorded so the agent does not trust GitHub's rewritten review commit id.
 */
export function headMoveInstruction(pr: Pick<AiReviewPr, "headSha" | "lastReviewedSha" | "lastReviewedAt">): string {
  const lastSha = pr.lastReviewedSha?.trim() ?? "";
  const last = lastSha
    ? `head ${lastSha}${pr.lastReviewedAt?.trim() ? ` em ${pr.lastReviewedAt.trim()}` : ""}`
    : "nenhuma";
  const head = pr.headSha.trim() || "desconhecido";
  return [
    "Regra do app, obrigatória:",
    `- Última review publicada por este app: ${last}.`,
    `- Head desta rodada: ${head}.`,
    "- Pode não publicar de novo só quando esses dois commits são o mesmo.",
    "- Se o head mudou, publique com post_review.py. O GitHub reescreve o commit_id de uma aprovação antiga para o head novo quando entra merge da base; isso não significa que nada foi commitado.",
    "- Nesse caso: se o diff de código da PR não mudou (ex.: só merge da base), APPROVE. Se o código mudou, use o veredito normal (🔴 → REQUEST_CHANGES; zero 🔴 e zero 🟠 → APPROVE; senão → COMMENT). Diff novo sozinho não impede APPROVE.",
    "- Terminar sem publicar quando o head mudou é erro.",
    "- Ignore o status de CI/checks da PR. Isso fica a cargo do dono da PR. Não bloqueie APPROVE por CI falhando e não comente falhas de pipeline. Avalie apenas o código."
  ].join("\n");
}
