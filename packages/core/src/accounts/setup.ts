import type { DataAccess } from '../data/access.ts'
import type { ObjectId } from '../db/index.ts'
import type { Env } from '../env.ts'
import { NotFoundError, ProviderError } from '../errors.ts'
import type { Logger } from '../log.ts'
import { syncPosts } from '../posts/sync.ts'
import { getProvider } from '../providers/registry.ts'
import type { SocialProvider } from '../providers/types.ts'
import { decryptSecret } from '../security/crypto.ts'
import type { Keyring } from '../security/crypto.ts'
import type { SocialAccountDoc } from './service.ts'

export interface SetupDeps {
  data: DataAccess
  env: Env
  keyring: Keyring
  logger: Logger
  providerFor?: (id: SocialAccountDoc['provider']) => SocialProvider
}

type SubscribeOutcome = 'subscribed' | 'failed'

/**
 * Asks the platform to send this account's events and records the result on the account, so a silent
 * failure can't leave an account that looks connected but never receives comments.
 * Temporary platform errors are rethrown so the queue retries; anything else is recorded and the
 * daily job tries again.
 */
async function subscribe(deps: SetupDeps, orgId: ObjectId, account: SocialAccountDoc): Promise<SubscribeOutcome> {
  const accounts = deps.data.forOrg(orgId).collection<SocialAccountDoc>('social_accounts')
  const providerFor = deps.providerFor ?? ((id) => getProvider(deps.env, id))
  try {
    await providerFor(account.provider).subscribeToWebhooks({
      providerAccountId: account.providerAccountId,
      accessToken: decryptSecret(account.token, deps.keyring),
    })
  } catch (err) {
    if (err instanceof ProviderError && err.retryable) throw err
    const reason = err instanceof ProviderError ? err.providerCode : 'subscribe_failed'
    await accounts.updateOne({ _id: account._id }, { $set: { webhookSubscribed: false, lastError: reason, updatedAt: new Date() } })
    deps.logger.warn({ err, provider: account.provider, accountId: account._id.toHexString() }, 'webhook subscription failed')
    return 'failed'
  }
  await accounts.updateOne({ _id: account._id }, { $set: { webhookSubscribed: true, updatedAt: new Date() }, $unset: { lastError: '' } })
  return 'subscribed'
}

/** After connecting: ask the platform to send events, then load recent posts. */
export async function setupConnectedAccount(deps: SetupDeps, orgId: ObjectId, accountId: ObjectId): Promise<void> {
  const scope = deps.data.forOrg(orgId)
  const account = await scope.collection<SocialAccountDoc>('social_accounts').findOne({ _id: accountId })
  if (!account) return
  await subscribe(deps, orgId, account)
  await syncPosts(deps, scope, account._id)
}

/** Daily: retry the event sign-up for connected accounts whose earlier attempt failed or never ran. */
export async function resubscribeMissingWebhooks(deps: SetupDeps): Promise<{ subscribed: number; failed: number }> {
  const db = await deps.data.db()
  // Maintenance scan across workspaces: ids only; each account is then read through its workspace scope.
  const due = await db
    .collection<{ _id: ObjectId; orgId: ObjectId }>('social_accounts')
    // false = refused earlier; missing = the sign-up job never finished (e.g. it couldn't be queued).
    .find({ status: 'active', webhookSubscribed: { $ne: true } }, { projection: { _id: 1, orgId: 1 } })
    .toArray()
  const result = { subscribed: 0, failed: 0 }
  for (const ref of due) {
    const account = await deps.data.forOrg(ref.orgId).collection<SocialAccountDoc>('social_accounts').findOne({ _id: ref._id })
    if (!account) continue
    try {
      result[(await subscribe(deps, ref.orgId, account)) === 'subscribed' ? 'subscribed' : 'failed']++
    } catch (err) {
      deps.logger.warn({ err, accountId: ref._id.toHexString() }, 'webhook subscription still unavailable; will retry tomorrow')
      result.failed++
    }
  }
  return result
}

/** "Try again" on the account page: ask the platform to send this account's comments now. */
export async function resubscribeAccount(
  deps: SetupDeps,
  orgId: ObjectId,
  accountId: ObjectId,
): Promise<{ signup: 'ok' | 'failed'; problem: string | null }> {
  const accounts = deps.data.forOrg(orgId).collection<SocialAccountDoc>('social_accounts')
  const account = await accounts.findOne({ _id: accountId })
  if (!account) throw new NotFoundError('Account not found')
  try {
    if ((await subscribe(deps, orgId, account)) === 'subscribed') return { signup: 'ok', problem: null }
  } catch (err) {
    // Temporary platform trouble: record it so the page shows it; the daily job retries too.
    const reason = err instanceof ProviderError ? err.providerCode : 'subscribe_failed'
    await accounts.updateOne({ _id: account._id }, { $set: { webhookSubscribed: false, lastError: reason, updatedAt: new Date() } })
    return { signup: 'failed', problem: reason }
  }
  const after = await accounts.findOne({ _id: account._id }, { projection: { lastError: 1 } })
  return { signup: 'failed', problem: after?.lastError ?? 'subscribe_failed' }
}
