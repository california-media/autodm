import { z } from 'zod'
import { simpleAutomationSchema } from '../automations/schema.ts'

export const AUTOMATION_STATUSES = ['draft', 'active', 'paused', 'archived'] as const
export const automationStatusSchema = z.enum(AUTOMATION_STATUSES)
export type AutomationStatus = z.infer<typeof automationStatusSchema>

export const automationStatsSchema = z.object({
  runs: z.number().int().nonnegative(),
  completed: z.number().int().nonnegative(),
  skipped: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
})
export type AutomationStats = z.infer<typeof automationStatsSchema>

export const triggerSummarySchema = z.object({
  anyComment: z.boolean(),
  keywords: z.array(z.string()),
  posts: z.union([z.literal('all'), z.number().int().positive()]),
})

export const automationSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  status: automationStatusSchema,
  accountId: z.string(),
  account: z.object({ username: z.string(), practice: z.boolean() }).nullable(),
  trigger: triggerSummarySchema,
  hasUnpublishedChanges: z.boolean(),
  stats: automationStatsSchema,
  updatedAt: z.iso.datetime(),
})
export type AutomationSummary = z.infer<typeof automationSummarySchema>

export const automationListSchema = z.object({ automations: z.array(automationSummarySchema) })
export type AutomationList = z.infer<typeof automationListSchema>

export const automationDetailSchema = z.object({
  automation: z.object({
    id: z.string(),
    name: z.string(),
    status: automationStatusSchema,
    form: simpleAutomationSchema,
    activeVersion: z.number().int().positive().nullable(),
    stats: automationStatsSchema,
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  }),
  hasUnpublishedChanges: z.boolean(),
  /** Names of other live automations on the same account that could answer the same comments. */
  overlaps: z.array(z.string()),
})
export type AutomationDetail = z.infer<typeof automationDetailSchema>

export const automationCreatedSchema = z.object({ id: z.string() })
