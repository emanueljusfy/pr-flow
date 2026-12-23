import * as z from "zod";

/** `gh pr view --json files` payload. Extra keys are ignored. */
export const pullRequestFilesResponseSchema = z.object({
  files: z.array(z.object({ path: z.string().min(1) }))
});
