import * as z from "zod";

export const slackPostMessageResponseSchema = z.object({
  ok: z.boolean(),
  error: z.string().optional(),
  ts: z.string().optional(),
  channel: z.string().optional()
});

export type SlackPostMessageResponse = z.infer<typeof slackPostMessageResponseSchema>;

export const slackConversationsOpenResponseSchema = z.object({
  ok: z.boolean(),
  error: z.string().optional(),
  channel: z.object({ id: z.string() }).optional()
});

export type SlackConversationsOpenResponse = z.infer<typeof slackConversationsOpenResponseSchema>;

export const slackPermalinkResponseSchema = z.object({
  ok: z.boolean(),
  error: z.string().optional(),
  permalink: z.string().optional()
});

export type SlackPermalinkResponse = z.infer<typeof slackPermalinkResponseSchema>;
