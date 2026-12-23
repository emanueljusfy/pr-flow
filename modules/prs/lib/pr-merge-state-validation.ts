import * as z from "zod";

/** `gh pr view --json headRefOid,mergeStateStatus,mergeable` payload. */
export const pullRequestMergeStateResponseSchema = z.object({
  headRefOid: z.string().min(1).nullable().optional(),
  mergeStateStatus: z.string().nullable().optional(),
  mergeable: z.string().nullable().optional()
});

export type PullRequestMergeStateResponse = z.infer<typeof pullRequestMergeStateResponseSchema>;
