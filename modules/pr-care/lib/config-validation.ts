import * as z from "zod";
import { ptBR } from "@/modules/messages/pt-BR";
import { careAgentArgs } from "@/modules/pr-care/lib/agent";
import { CARE_AGENT_CONCURRENCY_PRESETS, CARE_INTERVAL_PRESETS, CARE_ROUNDS_PAGE_SIZE } from "@/modules/pr-care/lib/domain";
import type { CareConfigPatch } from "@/modules/pr-care/lib/repository";

const copy = ptBR.prCare.validation;

export const careRoundsListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(CARE_ROUNDS_PAGE_SIZE)
});

export type CareRoundsListQuery = z.infer<typeof careRoundsListQuerySchema>;

const configPutSchema = z
  .object({
    enabled: z.boolean(),
    intervalMinutes: z.number().int(),
    agentConcurrency: z.number().int(),
    agentId: z.string().trim().min(1),
    model: z.string().trim()
  })
  .partial()
  .strict();

export type CareConfigValidation = { ok: true; patch: CareConfigPatch } | { ok: false; error: string };

export function validateCareConfigInput(body: unknown): CareConfigValidation {
  const parsed = configPutSchema.safeParse(body);
  if (!parsed.success) {
    return { ok: false, error: copy.invalidBody };
  }
  const input = parsed.data;
  if (input.intervalMinutes !== undefined && !(CARE_INTERVAL_PRESETS as readonly number[]).includes(input.intervalMinutes)) {
    return { ok: false, error: copy.interval(CARE_INTERVAL_PRESETS.join(", ")) };
  }
  if (
    input.agentConcurrency !== undefined &&
    !(CARE_AGENT_CONCURRENCY_PRESETS as readonly number[]).includes(input.agentConcurrency)
  ) {
    return { ok: false, error: copy.concurrency(CARE_AGENT_CONCURRENCY_PRESETS.join(", ")) };
  }
  if (input.agentId !== undefined && careAgentArgs(input.agentId, "m", "p") === null) {
    return { ok: false, error: copy.agent };
  }
  if (input.model !== undefined && !/^[A-Za-z0-9._-]{1,80}$/.test(input.model)) {
    return { ok: false, error: copy.model };
  }
  return { ok: true, patch: input };
}
