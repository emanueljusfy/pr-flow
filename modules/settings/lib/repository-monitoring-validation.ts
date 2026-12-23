import * as z from "zod";
import { monitoredRepositorySlugSchema } from "@/modules/prs/lib/monitored-repository-validation";

const loginSchema = z
  .string()
  .trim()
  .transform((login) => login.replace(/^@/, "").toLowerCase())
  .pipe(z.string().regex(/^[a-z0-9-]{1,39}$/));

export const repositoryActionsUpdateSchema = z
  .object({
    repository: monitoredRepositorySlugSchema.optional(),
    monitorEnabled: z.boolean().optional(),
    careEnabled: z.boolean().optional(),
    reviewAuthors: z.array(loginSchema).max(50).nullable().optional(),
    cwd: z.string().trim().max(500).nullable().optional()
  })
  .superRefine((value, ctx) => {
    const hasCwd = value.cwd !== undefined;
    const hasRepo =
      value.repository !== undefined &&
      (value.monitorEnabled !== undefined ||
        value.careEnabled !== undefined ||
        value.reviewAuthors !== undefined);
    if (!hasCwd && !hasRepo) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Informe uma ação de repositório ou o diretório de trabalho."
      });
    }
    if (
      (value.monitorEnabled !== undefined ||
        value.careEnabled !== undefined ||
        value.reviewAuthors !== undefined) &&
      value.repository === undefined
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["repository"],
        message: "Informe o repositório."
      });
    }
  });

/** Legacy toggle body — still accepted and mapped to monitorEnabled. */
export const repositoryMonitoringToggleSchema = z.object({
  repository: monitoredRepositorySlugSchema,
  enabled: z.boolean()
});

export type RepositoryActionsUpdateInput = z.infer<typeof repositoryActionsUpdateSchema>;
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
