import { describe, expect, it } from "vitest";
import { isDocsOnlyChange, isDocsOnlyPath, isRetriableDocsSkip } from "@/modules/pr-ai-review/lib/docs-only";

describe("isDocsOnlyPath", () => {
  it("treats .context, top-level docs, and markdown as documentation", () => {
    expect(isDocsOnlyPath(".context/kanban/1-backlog/EP-082.md")).toBe(true);
    expect(isDocsOnlyPath(".context/tracking/rup-log.md")).toBe(true);
    expect(isDocsOnlyPath("docs/06-board.md")).toBe(true);
    expect(isDocsOnlyPath("docs/diagram.png")).toBe(true);
    expect(isDocsOnlyPath("README.md")).toBe(true);
    expect(isDocsOnlyPath("notes/guide.mdx")).toBe(true);
  });

  it("keeps application code", () => {
    expect(isDocsOnlyPath("src/app.ts")).toBe(false);
    expect(isDocsOnlyPath("src/docs/helper.ts")).toBe(false);
    expect(isDocsOnlyPath("config/captcha-server.example.conf")).toBe(false);
    expect(isDocsOnlyPath("")).toBe(false);
  });
});

describe("isDocsOnlyChange", () => {
  it("requires every path to be documentation", () => {
    expect(isDocsOnlyChange([".context/kanban/EP-082.md", "docs/readme.md"])).toBe(true);
    expect(isDocsOnlyChange(["README.md", "src/app.ts"])).toBe(false);
    expect(isDocsOnlyChange([])).toBe(false);
  });
});

describe("isRetriableDocsSkip", () => {
  it("matches a finished docs skip and ignores an unchanged-sha skip", () => {
    expect(
      isRetriableDocsSkip({
        status: "succeeded",
        verdict: null,
        stdout: "Pulada: só docs — a PR #425 mexe apenas em arquivos `.context/`, sem código de app."
      })
    ).toBe(true);
    expect(
      isRetriableDocsSkip({
        status: "succeeded",
        verdict: null,
        stdout: "Pulada: o sha `4f60791` não mudou e já tem review minha nele."
      })
    ).toBe(false);
    expect(
      isRetriableDocsSkip({
        status: "succeeded",
        verdict: "APPROVE",
        stdout: "Pulada: só docs"
      })
    ).toBe(false);
    expect(
      isRetriableDocsSkip({
        status: "failed",
        verdict: null,
        stdout: "Pulada: só docs"
      })
    ).toBe(false);
  });
});
