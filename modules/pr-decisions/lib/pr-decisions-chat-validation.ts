import * as z from "zod";
import { ptBR } from "@/modules/messages/pt-BR";
import {
  prDecisionIdSchema,
  prDecisionsPrNumberSchema,
  prDecisionsRepoSchema
} from "@/modules/pr-decisions/lib/pr-decisions-validation";

const copy = ptBR.prDecisions.chat.validation;

export const PR_DECISIONS_CHAT_MESSAGE_MAX = 4000;
export const PR_DECISIONS_CHAT_HISTORY_MAX = 40;

export const prDecisionsChatSuggestionActionSchema = z.enum(["accept", "reject", "done"]);

export const prDecisionsChatItemSchema = z
  .object({
    id: prDecisionIdSchema,
    what: z.string().nullable(),
    proposal: z.string().nullable(),
    task: z.string().nullable(),
    manual: z.boolean(),
    link: z.string().nullable()
  })
  .strict();

export const prDecisionsChatMessageSchema = z
  .object({
    role: z.enum(["user", "assistant"]),
    content: z
      .string()
      .trim()
      .min(1, copy.messageEmpty)
      .max(PR_DECISIONS_CHAT_MESSAGE_MAX, copy.messageTooLong(PR_DECISIONS_CHAT_MESSAGE_MAX))
  })
  .strict();

export const prDecisionsChatBodySchema = z
  .object({
    repo: prDecisionsRepoSchema,
    pr: prDecisionsPrNumberSchema,
    decisionId: prDecisionIdSchema,
    item: prDecisionsChatItemSchema,
    messages: z
      .array(prDecisionsChatMessageSchema)
      .min(1, copy.messagesMissing)
      .max(PR_DECISIONS_CHAT_HISTORY_MAX, copy.messagesTooMany(PR_DECISIONS_CHAT_HISTORY_MAX))
  })
  .strict()
  .superRefine((body, ctx) => {
    if (body.item.id !== body.decisionId) {
      ctx.addIssue({ code: "custom", message: copy.itemIdMismatch, path: ["item", "id"] });
    }
    const last = body.messages[body.messages.length - 1];
    if (!last || last.role !== "user") {
      ctx.addIssue({ code: "custom", message: copy.lastMustBeUser, path: ["messages"] });
    }
  });

export const prDecisionsChatSuggestionSchema = z
  .object({
    action: prDecisionsChatSuggestionActionSchema
  })
  .strict();

export const prDecisionsChatAgentResultSchema = z
  .object({
    reply: z.string().trim().min(1),
    suggestion: prDecisionsChatSuggestionSchema.optional().nullable()
  })
  .transform((raw) => {
    const suggestion = raw.suggestion ?? undefined;
    return suggestion ? { reply: raw.reply, suggestion } : { reply: raw.reply };
  });

export type PrDecisionsChatBody = z.infer<typeof prDecisionsChatBodySchema>;
export type PrDecisionsChatSuggestionAction = z.infer<typeof prDecisionsChatSuggestionActionSchema>;
export type PrDecisionsChatAgentResult = z.infer<typeof prDecisionsChatAgentResultSchema>;
