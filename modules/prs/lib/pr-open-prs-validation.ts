import * as z from "zod";

const graphqlLoginSchema = z
  .object({
    login: z.string().nullable().optional()
  })
  .nullable()
  .optional();

const openPullRequestReviewSchema = z
  .object({
    state: z.string().nullable().optional(),
    submittedAt: z.string().nullable().optional(),
    body: z.string().nullable().optional(),
    author: graphqlLoginSchema
  })
  .nullable();

export const openPullRequestNodeSchema = z
  .object({
    id: z.string(),
    number: z.number(),
    title: z.string(),
    url: z.string(),
    createdAt: z.string().nullable().optional(),
    baseRefName: z.string().nullable().optional(),
    headRefName: z.string().nullable().optional(),
    headRefOid: z.string().nullable().optional(),
    isDraft: z.boolean().nullable().optional(),
    mergeable: z.string().nullable().optional(),
    author: graphqlLoginSchema,
    reviewThreads: z
      .object({
        nodes: z
          .array(
            z
              .object({
                isResolved: z.boolean().nullable().optional()
              })
              .nullable()
          )
          .nullable()
          .optional()
      })
      .nullable()
      .optional(),
    reviewRequests: z
      .object({
        nodes: z
          .array(
            z
              .object({
                requestedReviewer: graphqlLoginSchema
              })
              .nullable()
          )
          .nullable()
          .optional()
      })
      .nullable()
      .optional(),
    reviews: z
      .object({
        nodes: z.array(openPullRequestReviewSchema).nullable().optional()
      })
      .nullable()
      .optional()
  })
  .nullable();

export const openPullRequestsResponseSchema = z.object({
  data: z
    .object({
      repository: z
        .object({
          pullRequests: z
            .object({
              pageInfo: z
                .object({
                  hasNextPage: z.boolean().nullable().optional(),
                  endCursor: z.string().nullable().optional()
                })
                .nullable()
                .optional(),
              nodes: z.array(openPullRequestNodeSchema).nullable().optional()
            })
            .nullable()
            .optional()
        })
        .nullable()
        .optional()
    })
    .nullable()
    .optional(),
  errors: z
    .array(
      z.object({
        message: z.string().optional()
      })
    )
    .optional()
});

export type OpenPullRequestNode = NonNullable<z.infer<typeof openPullRequestNodeSchema>>;
