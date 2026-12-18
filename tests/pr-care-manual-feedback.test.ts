import { describe, expect, it, vi } from "vitest";
import { submitCareFeedback, type CareFeedbackDeps } from "@/modules/pr-care/lib/manual-feedback";
import { careFeedbackPending } from "@/modules/pr-care/lib/domain";
import {
  KEY,
  NOW,
  OLD_AT,
  draft,
  feedback,
  manualItem,
  stateWith
} from "./pr-care-manual-fixtures";
import { careState } from "./pr-care-fixtures";
import type { CareState } from "@/modules/pr-care/lib/domain";

const body = { repo: "jusfy-lawsuit-front", pr: 256, id: "d1", text: "  ANALYZE concluído  ", source: "owner" };

function deps(overrides: Partial<CareFeedbackDeps> = {}) {
  const saveState = vi.fn<(state: CareState, scope: { keys: string[]; global: boolean }) => Promise<void>>(async () => {});
  const startApply =
    overrides.startApply ?? vi.fn(async () => ({ status: "started" as const, roundId: "r1", done: Promise.resolve() }));
  return {
    saveState,
    startApply,
    deps: {
      now: () => NOW,
      loadState: async () => stateWith([manualItem()]),
      legacyImported: async () => true,
      ...overrides,
      saveState,
      startApply
    } satisfies CareFeedbackDeps
  };
}

describe("submitCareFeedback", () => {
  it("stores the feedback and starts a feedback apply", async () => {
    const { deps: d, saveState, startApply } = deps();
    const result = await submitCareFeedback(body, d);
    expect(result).toEqual({ ok: true, status: "received", applying: true });
    const [next, scope] = saveState.mock.calls[0] as unknown as [ReturnType<typeof stateWith>, { keys: string[]; global: boolean }];
    expect(scope).toEqual({ keys: [KEY], global: false });
    expect(next.prs[KEY]?.decisions?.items[0]?.feedback).toEqual({
      text: "ANALYZE concluído",
      source: "owner",
      at: NOW.toISOString()
    });
    expect(startApply).toHaveBeenCalledWith({ repo: "jusfy-lawsuit-front", pr: 256, ids: ["D1"], trigger: "feedback" });
  });

  it("rejects an invalid body and the 20000 character limit", async () => {
    const { deps: d, saveState } = deps();
    expect(await submitCareFeedback({ ...body, text: undefined }, d)).toMatchObject({ ok: false, code: "invalid" });
    expect(await submitCareFeedback({ ...body, id: "X1" }, d)).toMatchObject({ ok: false, code: "invalid" });
    expect(await submitCareFeedback({ ...body, text: "   " }, d)).toMatchObject({ ok: false, code: "invalid" });
    expect(await submitCareFeedback({ ...body, text: "a".repeat(20001) }, d)).toMatchObject({ ok: false, code: "invalid" });
    expect(await submitCareFeedback({ ...body, text: "a".repeat(20000) }, d)).toMatchObject({ ok: true });
    expect(saveState).toHaveBeenCalledTimes(1);
  });

  it("rejects an unknown or non-manual item", async () => {
    const items = [
      manualItem({ id: "D1", manual: undefined }),
      manualItem({ id: "D2", wait: true })
    ];
    const { deps: d, saveState } = deps({ loadState: async () => stateWith(items) });
    expect(await submitCareFeedback({ ...body, id: "D1" }, d)).toMatchObject({ ok: false, code: "unknown_item" });
    expect(await submitCareFeedback({ ...body, id: "D2" }, d)).toMatchObject({ ok: false, code: "unknown_item" });
    expect(await submitCareFeedback({ ...body, id: "D9" }, d)).toMatchObject({ ok: false, code: "unknown_item" });
    expect(await submitCareFeedback({ ...body, pr: 999 }, d)).toMatchObject({ ok: false, code: "unknown_item" });
    expect(saveState).not.toHaveBeenCalled();
  });

  it("rejects feedback for a settled item", async () => {
    const settled = careState({
      [KEY]: {
        threads: {},
        conversation: {},
        settled: [{ id: "D1", action: "done", what: "Rodar ANALYZE", commentUrl: "https://x#issuecomment-9", at: OLD_AT }]
      }
    });
    const { deps: d, saveState } = deps({ loadState: async () => settled });
    expect(await submitCareFeedback(body, d)).toMatchObject({ ok: false, code: "closed" });
    expect(saveState).not.toHaveBeenCalled();
  });

  it("keeps the feedback when the PR agent lock is held", async () => {
    const { deps: d, saveState, startApply } = deps({
      startApply: vi.fn(async () => ({ status: "skipped" as const, reason: "mutex_held" as const }))
    });
    const result = await submitCareFeedback(body, d);
    expect(result).toEqual({ ok: true, status: "received", applying: false });
    expect(saveState).toHaveBeenCalledTimes(1);
    expect(startApply).toHaveBeenCalledTimes(1);
  });

  it("replaces the feedback and marks the old draft stale", async () => {
    const old = manualItem({
      feedback: feedback("primeiro retorno", OLD_AT),
      draft: draft({ at: OLD_AT, feedbackAt: OLD_AT })
    });
    const { deps: d, saveState } = deps({ loadState: async () => stateWith([old]) });
    await submitCareFeedback({ ...body, text: "segundo retorno" }, d);
    const next = saveState.mock.calls[0]?.[0] as unknown as ReturnType<typeof stateWith>;
    const item = next.prs[KEY]?.decisions?.items[0];
    expect(item?.feedback?.text).toBe("segundo retorno");
    expect(item?.draft?.feedbackAt).toBe(OLD_AT);
    expect(careFeedbackPending(item!)).toBe(true);
  });

  it("answers unavailable before the care state is imported", async () => {
    const { deps: d, saveState, startApply } = deps({ legacyImported: async () => false });
    expect(await submitCareFeedback(body, d)).toMatchObject({ ok: false, code: "unavailable" });
    expect(saveState).not.toHaveBeenCalled();
    expect(startApply).not.toHaveBeenCalled();
  });
});
