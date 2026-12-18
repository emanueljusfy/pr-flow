import { z } from "zod";
import { ptBR } from "@/modules/messages/pt-BR";
import { CARE_RUNBOOK_ENVS } from "@/modules/pr-care/lib/domain";

const copy = ptBR.prDecisions.validation;

/** Every decisions page and comment targets repos of this GitHub org. */
export const PR_DECISIONS_OWNER = "jusfy";
export const PR_DECISION_TEXT_MAX = 500;
export const PR_DECISIONS_MAX = 50;

const DECISION_ID_PATTERN = /^D\d+$/;

export const prDecisionsRepoSchema = z
  .string()
  .trim()
  .min(1, copy.repoInvalid)
  .max(100, copy.repoInvalid)
  .regex(/^[A-Za-z0-9._-]+$/, copy.repoInvalid)
  .refine((repo) => !/^\.+$/.test(repo), copy.repoInvalid);

export const prDecisionsPrNumberSchema = z.coerce
  .number({ error: copy.prInvalid })
  .int(copy.prInvalid)
  .positive(copy.prInvalid)
  .max(10_000_000, copy.prInvalid);

export const prDecisionIdSchema = z.string().regex(DECISION_ID_PATTERN, copy.idInvalid);

export const prDecisionActionSchema = z.enum(["accept", "reject", "other", "done"]);

export const prDecisionTextSchema = z
  .string()
  .refine((text) => !/[\r\n]/.test(text), copy.textMultiline)
  .transform((text) => text.trim())
  .pipe(
    z
      .string()
      .min(1, copy.textRequired)
      .max(PR_DECISION_TEXT_MAX, copy.textTooLong(PR_DECISION_TEXT_MAX))
  );

export const prDecisionSchema = z
  .object({
    id: prDecisionIdSchema,
    action: prDecisionActionSchema,
    text: z.string().optional()
  })
  .strict()
  .transform((decision, ctx) => {
    if (decision.action !== "other") {
      return { id: decision.id, action: decision.action };
    }
    const text = prDecisionTextSchema.safeParse(decision.text ?? "");
    if (!text.success) {
      for (const issue of text.error.issues) {
        ctx.addIssue({ code: "custom", message: issue.message, path: ["text"] });
      }
      return z.NEVER;
    }
    return { id: decision.id, action: decision.action, text: text.data };
  });

export const prDecisionsBodySchema = z
  .object({
    repo: prDecisionsRepoSchema,
    pr: prDecisionsPrNumberSchema,
    decisions: z.array(prDecisionSchema).min(1, copy.noDecisions).max(PR_DECISIONS_MAX)
  })
  .strict()
  .superRefine((body, ctx) => {
    const seen = new Set<string>();
    for (const decision of body.decisions) {
      if (seen.has(decision.id)) {
        ctx.addIssue({ code: "custom", message: copy.duplicateId(decision.id), path: ["decisions"] });
      }
      seen.add(decision.id);
    }
  });

export type PrDecision = z.infer<typeof prDecisionSchema>;
export type PrDecisionAction = z.infer<typeof prDecisionActionSchema>;
export type PrDecisionsBody = z.infer<typeof prDecisionsBodySchema>;

/** `?ids=D1,d2, D3` → unique uppercase IDs in the given order. */
const prDecisionIdsParamSchema = z
  .string()
  .transform((raw) => [
    ...new Set(
      raw
        .split(",")
        .map((id) => id.trim().toUpperCase())
        .filter(Boolean)
    )
  ])
  .pipe(z.array(prDecisionIdSchema).min(1, copy.idsMissing).max(PR_DECISIONS_MAX));

export const prDecisionsPageQuerySchema = z.object({
  repo: prDecisionsRepoSchema,
  pr: prDecisionsPrNumberSchema,
  ids: prDecisionIdsParamSchema
});

export type PrDecisionsPageQuery = z.infer<typeof prDecisionsPageQuerySchema>;

/** Item of `prs["<repo>#<n>"].decisoes.itens[]` in the cuidar-prs state file. */
export const cuidarPrsDecisionItemSchema = z.object({
  id: z.string().trim().toUpperCase().pipe(prDecisionIdSchema),
  o_que: z.string().optional(),
  proposta: z.string().optional(),
  /** One sentence on what gets done, published on the PR. */
  fazer: z.string().optional(),
  /** Something only the owner can do (close a PR, change another repo). */
  manual: z.boolean().optional(),
  /** Waiting on another PR or person; owner has nothing to do now. */
  wait: z.boolean().optional(),
  link: z.string().optional(),
  /** Details the PR care routine writes; the old skill's file never has them. */
  title: z.string().optional().catch(undefined),
  blocking: z.boolean().optional().catch(undefined),
  requestedBy: z.string().optional().catch(undefined),
  history: z
    .array(z.object({ label: z.string(), url: z.string(), tone: z.enum(["neutral", "problem", "ok"]) }))
    .optional()
    .catch(undefined),
  steps: z.array(z.string()).optional().catch(undefined),
  reply: z.string().optional().catch(undefined),
  runbook: z
    .object({
      goal: z.string(),
      env: z.enum(CARE_RUNBOOK_ENVS),
      steps: z.array(z.string()),
      expected: z.string(),
      feedbackAsk: z.string()
    })
    .optional()
    .catch(undefined),
  feedback: z
    .object({ text: z.string(), source: z.enum(["owner", "agent"]), at: z.string() })
    .optional()
    .catch(undefined),
  draft: z
    .object({
      text: z.string(),
      status: z.enum(["ready", "missing"]),
      at: z.string(),
      feedbackAt: z.string()
    })
    .optional()
    .catch(undefined)
});

export type CuidarPrsDecisionItem = z.infer<typeof cuidarPrsDecisionItemSchema>;

/** Loose shape of the cuidar-prs state file; items are validated one by one. */
export const cuidarPrsStateSchema = z.object({
  prs: z.record(
    z.string(),
    z
      .object({
        decisoes: z
          .object({
            itens: z.array(z.unknown()).catch([]),
            desde: z.string().nullish().catch(null)
          })
          .nullish()
          .catch(null),
        conversa: z.record(z.string(), z.unknown()).nullish().catch(null)
      })
      .catch({})
  )
});

export function isHttpUrl(value: string | undefined): value is string {
  if (!value) {
    return false;
  }
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

export function buildPrDecisionsPrUrl(repo: string, pr: number): string {
  return `https://github.com/${PR_DECISIONS_OWNER}/${repo}/pull/${pr}`;
}
