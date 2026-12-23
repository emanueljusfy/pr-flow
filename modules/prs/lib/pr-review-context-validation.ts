import * as z from "zod";

/**
 * Shape of one row item in `pr_review_context_cache`. Unknown keys are dropped,
 * so rows written before the review body was removed still load, without it.
 */
const prReviewContextReviewSchema = z.object({
  login: z.string(),
  state: z.string(),
  submittedAt: z.string()
});

export const prReviewContextRecordSchema = z.object({
  id: z.string(),
  number: z.number(),
  title: z.string(),
  url: z.string(),
  repository: z.string(),
  authorLogin: z.string(),
  reviews: z.array(prReviewContextReviewSchema)
});

export const prReviewContextSchema = z.array(prReviewContextRecordSchema);
