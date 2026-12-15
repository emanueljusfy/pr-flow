import { z } from "zod";

/** One conversation comment of `gh pr view --json comments`. */
export const pullRequestCommentResponseSchema = z.object({
  author: z.object({ login: z.string() }).nullable().optional(),
  body: z.string(),
  url: z.string().catch(""),
  createdAt: z.string().catch("")
});

/** `gh pr view --json state,author,url,comments` payload; comments are validated one by one. */
export const pullRequestOverviewResponseSchema = z.object({
  state: z.enum(["OPEN", "CLOSED", "MERGED"]),
  author: z.object({ login: z.string() }).nullable().optional(),
  url: z.string().min(1),
  comments: z.array(z.unknown()).optional().catch([])
});

export type PullRequestOverviewResponse = z.infer<typeof pullRequestOverviewResponseSchema>;
