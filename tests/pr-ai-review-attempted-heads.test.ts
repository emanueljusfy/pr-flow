import { describe, expect, it } from "vitest";
import { headsClosedByRuns, type FinishedHeadRun } from "@/modules/pr-ai-review/lib/attempted-heads";

const url = "https://github.com/jusfy/jusfy-lawsuit/pull/413";

function row(overrides: Partial<FinishedHeadRun>): FinishedHeadRun {
  return {
    prUrl: url,
    headSha: "new-sha",
    status: "succeeded",
    verdict: null,
    stdout: "Pulada.",
    ...overrides
  };
}

describe("headsClosedByRuns", () => {
  it("keeps a moved head open after one silent skip that followed a posted review", () => {
    const closed = headsClosedByRuns([
      row({ headSha: "old-sha", verdict: "APPROVE", stdout: "APPROVE" }),
      row({ headSha: "new-sha", verdict: null, stdout: "Pulada: já existe APPROVE nesse sha." })
    ]);
    expect(closed.map((head) => head.headSha)).toEqual(["old-sha"]);
  });

  it("closes the head after a second silent skip", () => {
    const closed = headsClosedByRuns([
      row({ headSha: "old-sha", verdict: "APPROVE" }),
      row({ headSha: "new-sha" }),
      row({ headSha: "new-sha" })
    ]);
    expect(closed.map((head) => head.headSha).sort()).toEqual(["new-sha", "old-sha"]);
  });

  it("closes a silent skip when no review was ever posted", () => {
    expect(headsClosedByRuns([row({ headSha: "sha-1" })]).map((head) => head.headSha)).toEqual(["sha-1"]);
  });

  it("leaves a docs-only skip open", () => {
    const closed = headsClosedByRuns([
      row({
        stdout: "Pulada: só docs — a PR mexe apenas em arquivos .context/, sem código de app."
      })
    ]);
    expect(closed).toEqual([]);
  });
});
