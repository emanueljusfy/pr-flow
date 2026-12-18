import { describe, expect, it } from "vitest";
import { isBlockingCommentedReview } from "@/modules/prs/lib/core/blocking-commented-review";

describe("isBlockingCommentedReview", () => {
  it("red line prefix counts as blocking", () => {
    const prefixes = [
      "🔴 Bloqueante",
      "  🔴 Bloqueante",
      "- 🔴 Bloqueante",
      "* 🔴",
      "# 🔴",
      "> 🔴",
      "- > * # 🔴"
    ];

    expect(prefixes.map((body) => [body, isBlockingCommentedReview(body)])).toEqual(
      prefixes.map((body) => [body, true])
    );
    expect(isBlockingCommentedReview("\t🔴 Bloqueante")).toBe(true);
    expect(isBlockingCommentedReview("🔴 Bloqueante\ngate: 0 🔴, 0 🟡 confirmados")).toBe(true);
    expect(isBlockingCommentedReview("**Re-review**\n\n✅ Resolvido: x\n\n🔴 Bloqueante")).toBe(true);
  });

  it("COM-BLOQUEIO counts as blocking even with a gate trailer", () => {
    expect(
      isBlockingCommentedReview("**Decisão: só comentar (COM-BLOQUEIO).**\ngate: 0 🔴, 0 🟡 confirmados")
    ).toBe(true);
  });

  it("Ainda não aprovo counts as blocking in any case", () => {
    expect(isBlockingCommentedReview("Review da PR #117. Ainda não aprovo.")).toBe(true);
    expect(isBlockingCommentedReview("review ainda não aprovo")).toBe(true);
    expect(isBlockingCommentedReview("AINDA NÃO APROVO")).toBe(true);
  });

  it("non-blocking body stays open", () => {
    expect(isBlockingCommentedReview("gate: 0 🔴, 0 🟡 confirmados")).toBe(false);
    expect(isBlockingCommentedReview("texto 🔴 meio")).toBe(false);
    expect(isBlockingCommentedReview("✅ Resolvido\n⚠️ Não bloqueia")).toBe(false);
    expect(isBlockingCommentedReview("")).toBe(false);
    expect(isBlockingCommentedReview(" \t ")).toBe(false);
  });
});
