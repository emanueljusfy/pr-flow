import { describe, expect, it } from "vitest";
import {
  DEFAULT_AI_REVIEW_PROMPT_TEMPLATE,
  hasRequiredPlaceholder,
  renderAiReviewPrompt
} from "@/modules/pr-ai-review/lib/prompt-template";

const pr = {
  url: "https://github.com/jusfy/justracker-thanos/pull/699",
  repository: "jusfy/justracker-thanos",
  number: 699,
  title: "fix: limpa S3",
  authorLogin: "felipegmotta",
  headSha: "fe69f81"
};

describe("renderAiReviewPrompt", () => {
  it("renders every placeholder", () => {
    const template =
      "url={{pr_url}} repo={{repository}} n={{number}} t={{title}} a={{author}} sha={{head_sha}} again={{pr_url}} keep={{other}}";
    const rendered = renderAiReviewPrompt(template, pr);
    expect(rendered.startsWith(
      "url=https://github.com/jusfy/justracker-thanos/pull/699 repo=jusfy/justracker-thanos n=699 t=fix: limpa S3 a=felipegmotta sha=fe69f81 again=https://github.com/jusfy/justracker-thanos/pull/699 keep={{other}}"
    )).toBe(true);
    expect(rendered).toContain("Head desta rodada: fe69f81");
  });

  it("default template is per PR and carries the required placeholder", () => {
    expect(hasRequiredPlaceholder(DEFAULT_AI_REVIEW_PROMPT_TEMPLATE)).toBe(true);
    const rendered = renderAiReviewPrompt(DEFAULT_AI_REVIEW_PROMPT_TEMPLATE, pr);
    expect(rendered).toContain(pr.url);
    expect(rendered).toContain("post_review.py");
    expect(rendered).toContain("Head desta rodada: fe69f81");
    expect(rendered).toContain("Última review publicada por este app: nenhuma");
    expect(rendered).not.toMatch(/\{\{(pr_url|repository|number|title|author|head_sha|last_reviewed_sha|last_reviewed_at)\}\}/);
  });

  it("default template is a light review and does not invoke the-judge", () => {
    expect(DEFAULT_AI_REVIEW_PROMPT_TEMPLATE).toMatch(/review leve/i);
    expect(DEFAULT_AI_REVIEW_PROMPT_TEMPLATE).toMatch(/só correção/i);
    expect(DEFAULT_AI_REVIEW_PROMPT_TEMPLATE).toMatch(/no máximo 3 achados/i);
    expect(DEFAULT_AI_REVIEW_PROMPT_TEMPLATE).not.toMatch(/the-judge/i);
    expect(DEFAULT_AI_REVIEW_PROMPT_TEMPLATE).not.toMatch(/Fluxo the-judge/i);
  });

  it("default template tells the agent to APPROVE docs-only PRs instead of skipping", () => {
    expect(DEFAULT_AI_REVIEW_PROMPT_TEMPLATE).toMatch(/só altera markdown\/docs\/\.context[\s\S]*poste APPROVE/i);
    expect(DEFAULT_AI_REVIEW_PROMPT_TEMPLATE).not.toMatch(/Pulada: só docs/);
  });

  it("default template and mandatory rules tell the agent to ignore CI and review code only", () => {
    expect(DEFAULT_AI_REVIEW_PROMPT_TEMPLATE).toMatch(/Ignore o status de CI\/checks/i);
    expect(DEFAULT_AI_REVIEW_PROMPT_TEMPLATE).toMatch(/Avalie apenas o código/);
    const rendered = renderAiReviewPrompt("Custom {{pr_url}}", pr);
    expect(rendered).toMatch(/Ignore o status de CI\/checks/);
    expect(rendered).toMatch(/Avalie apenas o código/);
  });

  it("names the last posted head so a moved head cannot be treated as unchanged", () => {
    const rendered = renderAiReviewPrompt(DEFAULT_AI_REVIEW_PROMPT_TEMPLATE, {
      ...pr,
      lastReviewedSha: "a015b79",
      lastReviewedAt: "2026-12-02T13:36:29.000Z"
    });
    expect(rendered).toContain("última review publicada (a015b79)");
    expect(rendered).toContain("head a015b79 em 2026-12-02T13:36:29.000Z");
    expect(rendered).toContain("Se o head mudou, publique com post_review.py");
  });

  it("head-move rules still allow APPROVE when code changed but findings are clean", () => {
    expect(DEFAULT_AI_REVIEW_PROMPT_TEMPLATE).toMatch(/Diff novo sozinho não impede APPROVE/);
    expect(DEFAULT_AI_REVIEW_PROMPT_TEMPLATE).not.toMatch(
      /APPROVE se o diff de código não mudou; senão COMMENT ou REQUEST_CHANGES/
    );
    const rendered = renderAiReviewPrompt("Custom {{pr_url}}", pr);
    expect(rendered).toMatch(/Diff novo sozinho não impede APPROVE/);
    expect(rendered).toMatch(/zero 🔴 e zero 🟠 → APPROVE/);
  });
});
