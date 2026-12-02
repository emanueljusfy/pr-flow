import { z } from "zod";
import { monitoredRepositorySlugSchema } from "@/modules/prs/lib/monitored-repository-validation";

export const repositoryMonitoringToggleSchema = z.object({
  repository: monitoredRepositorySlugSchema,
  enabled: z.boolean()
});

export type RepositoryMonitoringToggleInput = z.infer<typeof repositoryMonitoringToggleSchema>;

export function formatRepositoryMonitoringZodError(error: z.ZodError): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "_form";
    if (!errors[key]) {
      errors[key] = issue.message;
    }
  }
  return errors;
}
