import * as z from "zod";

/** `gh pr view --json comments`: only the fields PR Flow reads. */
export const pullRequestCommentsResponseSchema = z.object({
  comments: z
    .array(
      z.object({
        author: z.object({ login: z.string() }).nullish(),
        body: z.string(),
        createdAt: z.string(),
        url: z.string()
      })
    )
    .default([])
});
