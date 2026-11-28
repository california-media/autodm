import { z } from 'zod'

export const AUDIT_ACTIONS = [
  'workspace.created',
  'workspace.updated',
  'account.connected',
  'account.disconnected',
  'automation.created',
  'automation.activated',
  'automation.paused',
  'automation.resumed',
  'automation.archived',
] as const

export const auditEntrySchema = z.object({
  id: z.string(),
  action: z.enum(AUDIT_ACTIONS),
  actor: z.object({ id: z.string().nullable(), name: z.string().nullable() }),
  target: z.object({ type: z.string(), id: z.string() }).nullable(),
  meta: z.record(z.string(), z.unknown()),
  createdAt: z.iso.datetime(),
})

export const auditPageSchema = z.object({
  items: z.array(auditEntrySchema),
  nextBefore: z.string().nullable(),
})

export type AuditAction = (typeof AUDIT_ACTIONS)[number]
export type AuditEntry = z.infer<typeof auditEntrySchema>
export type AuditPage = z.infer<typeof auditPageSchema>
