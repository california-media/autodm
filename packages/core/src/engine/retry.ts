import type { MessagesCheckResult } from '@autodm/shared'
import type { SocialAccountDoc } from '../accounts/service.ts'
import type { AutomationDoc } from '../automations/service.ts'
import type { Filter } from 'mongodb'
import { ObjectId } from '../db/index.ts'
import { NotFoundError } from '../errors.ts'
import { getProvider } from '../providers/registry.ts'
import { decryptSecret } from '../security/crypto.ts'
import { enqueueStep, runsOf } from './runs.ts'
import type { EngineDeps, RunDoc } from './types.ts'

/** Instagram accepts a private reply up to 7 days after the comment; older failed runs stay failed. */
export const RETRY_WINDOW_MS = 7 * 24 * 3_600_000

/** Failures that sending again can't fix: the automation or the run itself is broken. */
const NOT_RETRYABLE = new Set(['too_many_steps', 'missing_step', 'missing_version', 'missing_contact', 'account_disconnected'])

export function canRetryRun(run: Pick<RunDoc, 'status' | 'error' | 'createdAt'>, now: Date): boolean {
  return run.status === 'failed' && !NOT_RETRYABLE.has(run.error ?? '') && now.getTime() - run.createdAt.getTime() <= RETRY_WINDOW_MS
}

/** Runs whose message Instagram refused because the account had messages switched off, still sendable. */
export function missedMessagesFilter(accountId: ObjectId, now: Date): Filter<RunDoc> {
  return { accountId, status: 'failed', error: 'messages_access_off', createdAt: { $gte: new Date(now.getTime() - RETRY_WINDOW_MS) } }
}

/**
 * Sends a failed run again from the step that failed. Steps already sent stay sent (each step's send
 * is keyed by its visit, and the failed visit was counted), so nothing reaches the person twice.
 * Returns false when the run isn't a failed run that can still be sent.
 */
export async function retryRun(deps: EngineDeps, orgId: ObjectId, runId: ObjectId): Promise<boolean> {
  const scope = deps.data.forOrg(orgId)
  const now = deps.now?.() ?? new Date()
  const run = await runsOf(scope).findOne({ _id: runId }, { projection: { status: 1, error: 1, createdAt: 1, automationId: 1 } })
  if (!run || !canRetryRun(run, now)) return false
  // The status filter makes this the one caller that reopens the run.
  const reopened = await runsOf(scope).updateOne(
    { _id: runId, status: 'failed', error: run.error ?? { $exists: false } },
    { $set: { status: 'running', steps: 0, lockedUntil: null, lockToken: null, updatedAt: now }, $unset: { error: '' } },
  )
  if (reopened.modifiedCount === 0) return false
  // It'll be counted again (completed, skipped or failed) when it ends.
  await scope.collection<AutomationDoc>('automations').updateOne({ _id: run.automationId }, { $inc: { 'stats.failed': -1 } })
  await enqueueStep(deps, orgId, runId)
  return true
}

const OBJECT_ID_HEX = /^[0-9a-f]{24}$/i

/** "Send again" on one run of an automation in this workspace; 404 when the run isn't there. */
export async function retryAutomationRun(deps: EngineDeps, orgId: ObjectId, automationId: string, runId: string): Promise<boolean> {
  const found =
    OBJECT_ID_HEX.test(automationId) && OBJECT_ID_HEX.test(runId)
      ? await runsOf(deps.data.forOrg(orgId)).findOne({ _id: new ObjectId(runId), automationId: new ObjectId(automationId) }, { projection: { _id: 1 } })
      : null
  if (!found) throw new NotFoundError('Run not found')
  return retryRun(deps, orgId, found._id)
}

/** Sends again every message Instagram refused while the account had messages switched off. */
export async function resendMissedMessages(deps: EngineDeps, orgId: ObjectId, accountId: ObjectId): Promise<number> {
  const now = deps.now?.() ?? new Date()
  const missed = await runsOf(deps.data.forOrg(orgId)).find(missedMessagesFilter(accountId, now), { projection: { _id: 1 } }).toArray()
  let resent = 0
  for (const run of missed) if (await retryRun(deps, orgId, run._id)) resent++
  return resent
}

/**
 * "Check again" on the account page: asks the platform (read-only) whether messages are allowed now.
 * Allowed: clears the warning and sends the missed messages. Still off: keeps (or sets) the warning.
 */
export async function checkMessagesAccess(deps: EngineDeps, orgId: ObjectId, accountId: ObjectId): Promise<MessagesCheckResult> {
  const scope = deps.data.forOrg(orgId)
  const accounts = scope.collection<SocialAccountDoc>('social_accounts')
  const account = await accounts.findOne({ _id: accountId })
  if (!account) throw new NotFoundError('Account not found')
  const provider = deps.providerFor?.(account.provider) ?? getProvider(deps.env, account.provider)
  const allowed = await provider.checkMessagingAccess({
    providerAccountId: account.providerAccountId,
    accessToken: decryptSecret(account.token, deps.keyring),
    scope,
    accountId: account._id,
  })
  const now = deps.now?.() ?? new Date()
  if (!allowed) {
    await accounts.updateOne({ _id: accountId, messagesBlockedAt: { $exists: false } }, { $set: { messagesBlockedAt: now, updatedAt: now } })
    return { messages: 'blocked', resent: 0 }
  }
  await accounts.updateOne({ _id: accountId }, { $unset: { messagesBlockedAt: '' } })
  return { messages: 'ok', resent: await resendMissedMessages(deps, orgId, accountId) }
}
