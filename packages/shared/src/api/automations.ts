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

export const RUN_STATUSES = ['running', 'waiting', 'completed', 'failed', 'skipped', 'cancelled'] as const
export const RUN_LOG_STATUSES = ['sent', 'skipped_policy', 'failed', 'waiting', 'tapped', 'done'] as const

export const runLogEntrySchema = z.object({
  nodeId: z.string(),
  kind: z.string(),
  status: z.enum(RUN_LOG_STATUSES),
  reason: z.string().optional(),
  text: z.string().optional(),
  result: z.enum(['following', 'not_following', 'unknown']).optional(),
  at: z.iso.datetime(),
})
export type RunLogEntryView = z.infer<typeof runLogEntrySchema>

export const automationRunSchema = z.object({
  id: z.string(),
  status: z.enum(RUN_STATUSES),
  error: z.string().nullable(),
  contact: z.object({ username: z.string().nullable() }),
  comment: z.object({ text: z.string() }).nullable(),
  createdAt: z.iso.datetime(),
  log: z.array(runLogEntrySchema),
  /** A failed run Instagram may still accept (comment up to 7 days old): the owner can send it again. */
  canRetry: z.boolean(),
})
export type AutomationRun = z.infer<typeof automationRunSchema>

export const automationRunListSchema = z.object({ runs: z.array(automationRunSchema) })

export const runRetriedSchema = z.object({ retried: z.boolean() })
export type AutomationRunList = z.infer<typeof automationRunListSchema>
