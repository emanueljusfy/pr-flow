import { z } from "zod";
import { ptBR } from "@/modules/messages/pt-BR";
import { getCareConfig, loadCareState, saveCareState } from "@/modules/pr-care/lib/repository";
import {
  CARE_FEEDBACK_MAX,
  type CareDecisionItem,
  type CareState
} from "@/modules/pr-care/lib/domain";
import {
  startCareDecisionApply,
  type CareDecisionApplyResult,
  type CareDecisionApplyInput
} from "@/modules/pr-care/lib/decision-apply";

export const careFeedbackBodySchema = z
  .object({
    repo: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .regex(/^[A-Za-z0-9._-]+$/),
    pr: z.coerce.number().int().positive().max(10_000_000),
    id: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^D\d+$/),
    text: z.string().trim().min(1).max(CARE_FEEDBACK_MAX),
    source: z.enum(["owner", "agent"]).optional()
  })
  .strict();

export type CareFeedbackBody = z.infer<typeof careFeedbackBodySchema>;

export type CareFeedbackErrorCode = "invalid" | "unknown_item" | "closed" | "unavailable";

export type CareFeedbackResult =
  | { ok: true; status: "received"; applying: boolean }
  | { ok: false; code: CareFeedbackErrorCode; error: string };

export type CareFeedbackDeps = {
  now?: () => Date;
  loadState?: () => Promise<CareState>;
  saveState?: (state: CareState, scope: { keys: string[]; global: boolean }) => Promise<void>;
  legacyImported?: () => Promise<boolean>;
  startApply?: (input: CareDecisionApplyInput) => Promise<CareDecisionApplyResult>;
};

const copy = ptBR.prCare.manual.feedback;

function findItem(state: CareState, key: string, id: string): CareDecisionItem | undefined {
  return state.prs[key]?.decisions?.items.find((item) => item.id === id);
}

/**
 * Stores what came back for a manual item and starts a single-PR apply that drafts the reply.
 * Never throws: an apply that cannot start leaves the feedback stored for the next round.
 */
export async function submitCareFeedback(body: unknown, deps: CareFeedbackDeps = {}): Promise<CareFeedbackResult> {
  const parsed = careFeedbackBodySchema.safeParse(body);
  if (!parsed.success) {
    return { ok: false, code: "invalid", error: copy.invalid };
  }
  const { repo, pr, id, text, source } = parsed.data;
  const key = `${repo}#${pr}`;
  const now = (deps.now ?? (() => new Date()))();

  const legacy = await (deps.legacyImported ?? (async () => (await getCareConfig()).legacyImported))();
  if (!legacy) {
    return { ok: false, code: "unavailable", error: copy.unavailable };
  }

  const state = await (deps.loadState ?? loadCareState)();
  if ((state.prs[key]?.settled ?? []).some((entry) => entry.id === id)) {
    return { ok: false, code: "closed", error: copy.closed };
  }
  const item = findItem(state, key, id);
  if (!item || !item.manual || item.wait) {
    return { ok: false, code: "unknown_item", error: copy.unknownItem };
  }

  const next = structuredClone(state);
  const stored = findItem(next, key, id);
  if (stored) {
    stored.feedback = { text, source: source ?? "agent", at: now.toISOString() };
  }
  await (deps.saveState ?? ((value, scope) => saveCareState(value, scope)))(next, { keys: [key], global: false });

  let applying = false;
  try {
    const started = await (deps.startApply ?? startCareDecisionApply)({ repo, pr, ids: [id], trigger: "feedback" });
    applying = started.status === "started";
  } catch {
    applying = false;
  }
  return { ok: true, status: "received", applying };
}
