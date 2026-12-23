import * as z from "zod";
import { monitoredRepositorySlugSchema } from "@/modules/prs/lib/monitored-repository-validation";

/** Query string of `GET /api/settings/repositories/authors`. */
export const repositoryUsersSearchQuerySchema = z.object({
  repository: monitoredRepositorySlugSchema,
  q: z.string().trim().min(1).max(60)
});

export const repositoryUserSchema = z.object({
  login: z.string().min(1),
  name: z.string().nullable()
});

/** Response body of `GET /api/settings/repositories/authors`. */
export const repositoryUsersSearchResponseSchema = z.object({
  users: z.array(repositoryUserSchema)
});

export type RepositoryUser = z.infer<typeof repositoryUserSchema>;
