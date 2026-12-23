import * as z from "zod";

/** Datasets the PR pages read from the local API; each one has its own client store. */
export const PR_SYNC_DATASETS = ["monitor", "reviewerQueue"] as const;

export const prSyncDatasetSchema = z.enum(PR_SYNC_DATASETS);

export type PrSyncDataset = z.infer<typeof prSyncDatasetSchema>;

/**
 * ISO time of the last server-side change of a dataset. A cache write uses the row's
 * `synced_at`, so it equals the `fetchedAt` the API answers right after the change.
 */
const versionSchema = z.iso.datetime();

/** SSE `dataset`: what `/api/prs/events` sends when a dataset changed. No payload on purpose. */
export const prDatasetChangedEventSchema = z.object({
  dataset: prSyncDatasetSchema,
  version: versionSchema
});

export type PrDatasetChangedEvent = z.infer<typeof prDatasetChangedEventSchema>;

/** SSE `ready`: sent on every (re)connect; `null` means no change since the server started. */
export const prDatasetReadyEventSchema = z.object({
  versions: z.object({
    monitor: versionSchema.nullable(),
    reviewerQueue: versionSchema.nullable()
  })
});

export type PrDatasetVersions = z.infer<typeof prDatasetReadyEventSchema>["versions"];
