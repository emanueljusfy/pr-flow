import * as z from "zod";

export const KANBAN_MAX_TITLE = 200;
export const KANBAN_MAX_DESCRIPTION = 2000;

export const kanbanTitleSchema = z.string().trim().min(1).max(KANBAN_MAX_TITLE);
export const kanbanDescriptionSchema = z.string().max(KANBAN_MAX_DESCRIPTION);
export const kanbanClientIdSchema = z.string().trim().min(1).max(100);
export const kanbanClientIdQuerySchema = kanbanClientIdSchema;

export const kanbanColumnCreateBodySchema = z.object({
  clientId: kanbanClientIdSchema,
  name: kanbanTitleSchema,
  position: z.number().int().min(0).optional()
});

export const kanbanColumnPatchBodySchema = z.object({
  clientId: kanbanClientIdSchema,
  name: kanbanTitleSchema
});

export const kanbanColumnOrderBodySchema = z.object({
  clientId: kanbanClientIdSchema,
  columnIds: z.array(z.string().min(1)).min(1)
});

export const kanbanCardCreateBodySchema = z.object({
  clientId: kanbanClientIdSchema,
  columnId: z.string().min(1),
  title: kanbanTitleSchema,
  description: kanbanDescriptionSchema.optional(),
  position: z.number().int().min(0).optional()
});

export const kanbanCardPatchBodySchema = z
  .object({
    clientId: kanbanClientIdSchema,
    title: kanbanTitleSchema.optional(),
    description: kanbanDescriptionSchema.optional()
  })
  .refine((body) => body.title !== undefined || body.description !== undefined, {
    message: "title or description required"
  });

export const kanbanCardMoveBodySchema = z.object({
  clientId: kanbanClientIdSchema,
  columnId: z.string().min(1),
  position: z.number().int().min(0)
});
