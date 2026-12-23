import * as z from "zod";

/** `gh pr view --json state,author,url` payload. */
export const pullRequestOverviewResponseSchema = z.object({
  state: z.enum(["OPEN", "CLOSED", "MERGED"]),
  author: z.object({ login: z.string() }).nullable().optional(),
  url: z.string().min(1)
});

export type PullRequestOverviewResponse = z.infer<typeof pullRequestOverviewResponseSchema>;
