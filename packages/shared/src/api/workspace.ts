import { z } from 'zod'
import { ROLES } from '../roles.ts'
import { isValidTimeZone } from '../timezones.ts'

export const roleSchema = z.enum(ROLES)

export const trialSchema = z.object({
  endsAt: z.iso.datetime(),
  daysLeft: z.number().int().nonnegative(),
  active: z.boolean(),
})

export const workspaceSchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  timezone: z.string(),
  role: roleSchema,
  trial: trialSchema,
  /** Billing exists on this deployment: show the trial and enforce it. */
  billing: z.boolean().default(false),
})

export const workspaceSummarySchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  role: roleSchema,
})

export const workspaceListSchema = z.object({ workspaces: z.array(workspaceSummarySchema) })

export const workspaceNameSchema = z.string().trim().min(1, 'Enter a name').max(60, 'Keep it under 60 characters')
export const timeZoneSchema = z.string().refine(isValidTimeZone, 'Choose a time zone from the list')

export const updateWorkspaceSchema = z
  .object({ name: workspaceNameSchema.optional(), timezone: timeZoneSchema.optional() })
  .refine((v) => v.name !== undefined || v.timezone !== undefined, 'Nothing to update')

export const overviewSchema = z.object({
  checklist: z.object({
    accountConnected: z.boolean(),
    automationCreated: z.boolean(),
    automationTested: z.boolean(),
    automationActive: z.boolean(),
  }),
  trial: trialSchema,
  accounts: z.number().int().nonnegative(),
})

export type Trial = z.infer<typeof trialSchema>
export type Workspace = z.infer<typeof workspaceSchema>
export type WorkspaceSummary = z.infer<typeof workspaceSummarySchema>
export type WorkspaceList = z.infer<typeof workspaceListSchema>
export type UpdateWorkspace = z.infer<typeof updateWorkspaceSchema>
export type Overview = z.infer<typeof overviewSchema>
