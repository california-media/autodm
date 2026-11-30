import type { DataAccess } from '../data/access.ts'
import type { ObjectId } from '../db/index.ts'

export type SendKind = 'public_reply' | 'private_reply' | 'dm'

export const POLICY_REASONS = [
  'account_not_active',
  'workspace_inactive',
  'opted_out',
  'comment_too_old',
  'already_replied_privately',
  'outside_messaging_window',
] as const
export type PolicyReason = (typeof POLICY_REASONS)[number]

const HOUR_MS = 3_600_000
/** Instagram: one private reply per comment, within 7 days of it. */
export const PRIVATE_REPLY_WINDOW_MS = 7 * 24 * HOUR_MS
/** Instagram: free-form messages only within 24 hours of the person's last message or tap. */
export const MESSAGING_WINDOW_MS = 24 * HOUR_MS

export interface PolicyInput {
  kind: SendKind
  now: Date
  accountStatus: string
  workspaceActive: boolean
  contact: { optedOut?: boolean; lastInboundAt?: Date | null }
  comment: { createdAt: Date; privateReplySentAt?: Date | null } | null
}

/**
 * Spec §10.3: checked before every send. A refusal is final for that step: it is recorded with a
 * plain reason and never deferred past the platform's window.
 */
export function checkPolicy(p: PolicyInput): { ok: true } | { ok: false; reason: PolicyReason } {
  if (p.accountStatus !== 'active') return { ok: false, reason: 'account_not_active' }
  if (!p.workspaceActive) return { ok: false, reason: 'workspace_inactive' }
  if (p.contact.optedOut) return { ok: false, reason: 'opted_out' }
  if (p.kind === 'private_reply') {
    if (!p.comment || p.now.getTime() - p.comment.createdAt.getTime() > PRIVATE_REPLY_WINDOW_MS) return { ok: false, reason: 'comment_too_old' }
    if (p.comment.privateReplySentAt) return { ok: false, reason: 'already_replied_privately' }
  }
  if (p.kind === 'dm') {
    const last = p.contact.lastInboundAt?.getTime()
    if (last === undefined || p.now.getTime() - last > MESSAGING_WINDOW_MS) return { ok: false, reason: 'outside_messaging_window' }
  }
  return { ok: true }
}

/** The workspace may send while its trial (or, later, its plan) is active. Without billing, always. */
export async function workspaceCanSend(data: DataAccess, orgId: ObjectId, now: Date, opts: { billing: boolean }): Promise<boolean> {
  if (!opts.billing) return true
  const org = await data.system<{ _id: ObjectId; trialEndsAt?: Date; createdAt?: Date }>('organization').findOne(
    { _id: orgId },
    { projection: { trialEndsAt: 1, createdAt: 1 } },
  )
  const endsAt = org?.trialEndsAt ?? org?.createdAt
  return Boolean(endsAt && endsAt.getTime() > now.getTime())
}
