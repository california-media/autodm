import type { SocialAccountDoc } from '../accounts/service.ts'
import type { DataAccess } from '../data/access.ts'
import type { ObjectId } from '../db/index.ts'
import type { Env } from '../env.ts'
import type { Logger } from '../log.ts'
import { getProvider } from '../providers/registry.ts'
import type { SocialProvider } from '../providers/types.ts'
import type { JobQueue } from '../queue/types.ts'
import { decryptSecret } from '../security/crypto.ts'
import type { Keyring } from '../security/crypto.ts'
import { storeEvents } from './ingest.ts'

const LOOKBACK_MS = 24 * 3_600_000
/** Each check re-reads a little before the last one, so a comment can't slip between two checks. */
const OVERLAP_MS = 2 * 60_000
const MEDIA_PER_CHECK = 10

export interface PollDeps {
  data: DataAccess
  env: Env
  keyring: Keyring
  logger: Logger
  queue: JobQueue
  providerFor?: (id: SocialAccountDoc['provider']) => SocialProvider
}

/**
 * Comment check: for connected accounts with an automation switched on, ask the platform for new
 * comments and feed them into the normal pipeline (deduplicated with webhooks). Used while Meta isn't
 * delivering comment notifications (before App Review) and as a safety net afterwards.
 */
export async function pollComments(deps: PollDeps, now = new Date()): Promise<{ accounts: number; comments: number }> {
  const providerFor = deps.providerFor ?? ((id) => getProvider(deps.env, id))
  const db = await deps.data.db()
  // Maintenance scan across workspaces: ids only; each account is then read through its workspace scope.
  const refs = await db
    .collection<{ _id: ObjectId; orgId: ObjectId }>('social_accounts')
    .find({ status: 'active', provider: { $ne: 'mock' } }, { projection: { _id: 1, orgId: 1 } })
    .toArray()
  const result = { accounts: 0, comments: 0 }
  for (const ref of refs) {
    const scope = deps.data.forOrg(ref.orgId)
    const live = await scope.collection('automations').countDocuments({ status: 'active', 'trigger.accountId': ref._id })
    if (live === 0) continue
    const accounts = scope.collection<SocialAccountDoc>('social_accounts')
    const account = await accounts.findOne({ _id: ref._id })
    if (!account) continue
    const provider = providerFor(account.provider)
    if (!provider.listRecentComments) continue
    const since = new Date(
      Math.max(account.connectedAt.getTime(), now.getTime() - LOOKBACK_MS, (account.lastCommentPollAt?.getTime() ?? 0) - OVERLAP_MS),
    )
    try {
      const events = await provider.listRecentComments(
        { providerAccountId: account.providerAccountId, accessToken: decryptSecret(account.token, deps.keyring), scope, accountId: account._id },
        { since, mediaLimit: MEDIA_PER_CHECK },
      )
      const { accepted } = await storeEvents(deps, provider.id, events)
      await accounts.updateOne({ _id: account._id }, { $set: { lastCommentPollAt: now } })
      result.accounts++
      result.comments += accepted
      if (accepted > 0) deps.logger.info({ accountId: account._id.toHexString(), accepted }, 'comment check found new comments')
    } catch (err) {
      deps.logger.warn({ err, accountId: account._id.toHexString() }, 'comment check failed; will try again')
    }
  }
  return result
}
