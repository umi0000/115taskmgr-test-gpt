import { z } from "zod";

export const taskPrioritySchema = z.enum(["low", "normal", "high", "urgent"]);
export const taskStatusSchema = z.enum(["draft", "open", "in_progress", "in_review", "completed", "archived"]);

export const assigneeInputSchema = z.object({
  userId: z.string().min(1),
  memberSubsidyCents: z.number().int().nonnegative().nullable().default(null),
});

export const createTaskSchema = z.object({
  title: z.string().trim().min(1).max(160),
  description: z.string().max(20_000).default(""),
  priority: taskPrioritySchema.default("normal"),
  dueAt: z.string().datetime({ offset: true }).nullable().default(null),
  baseSubsidyCents: z.number().int().nonnegative().default(0),
  claimable: z.boolean().default(true),
  assignees: z.array(assigneeInputSchema).max(100).default([]),
});

export const updateTaskSchema = createTaskSchema.omit({ assignees: true }).partial();

export const reviewSchema = z.object({
  decision: z.enum(["approve", "reject"]),
  note: z.string().trim().max(2_000).default(""),
});

export const submitSchema = z.object({
  note: z.string().trim().max(2_000).default(""),
});

export const listTaskQuerySchema = z.object({
  view: z.enum(["all", "mine", "available"]).default("all"),
  status: taskStatusSchema.optional(),
  priority: taskPrioritySchema.optional(),
  assignee: z.string().optional(),
  q: z.string().trim().max(100).optional(),
  dueBefore: z.string().datetime({ offset: true }).optional(),
  dueAfter: z.string().datetime({ offset: true }).optional(),
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
