import type { DataAccess } from '../data/access.ts'
import type { ObjectId } from '../db/index.ts'
import type { Env } from '../env.ts'
import { ProviderError } from '../errors.ts'
import type { Logger } from '../log.ts'
import { getProvider } from '../providers/registry.ts'
import type { SocialProvider } from '../providers/types.ts'
import { decryptSecret, encryptSecret } from '../security/crypto.ts'
import type { Keyring } from '../security/crypto.ts'
import type { SocialAccountDoc } from './service.ts'

const RENEW_WITHIN_MS = 10 * 86_400_000

/**
 * Daily: renew platform access keys that expire within 10 days. Only the platform saying the key is no
 * longer valid marks the account "Needs reconnecting"; anything else is retried the next day.
 */
export async function refreshExpiringTokens(
  deps: { data: DataAccess; keyring: Keyring; env: Env; logger: Logger; providerFor?: (id: SocialAccountDoc['provider']) => SocialProvider },
  now = new Date(),
): Promise<{ refreshed: number; expired: number; skipped: number }> {
  const providerFor = deps.providerFor ?? ((id) => getProvider(deps.env, id))
  const db = await deps.data.db()
  // Maintenance scan across workspaces: ids only; each update then goes through the workspace scope.
  const due = await db
    .collection<{ _id: ObjectId; orgId: ObjectId }>('social_accounts')
    .find(
      { status: 'active', tokenExpiresAt: { $ne: null, $lt: new Date(now.getTime() + RENEW_WITHIN_MS) } },
      { projection: { _id: 1, orgId: 1 } },
    )
    .toArray()

  const result = { refreshed: 0, expired: 0, skipped: 0 }
  for (const ref of due) {
    const accounts = deps.data.forOrg(ref.orgId).collection<SocialAccountDoc>('social_accounts')
    const account = await accounts.findOne({ _id: ref._id })
    if (!account) continue
    try {
      const fresh = await providerFor(account.provider).refreshAccessToken(decryptSecret(account.token, deps.keyring))
      await accounts.updateOne(
        { _id: account._id },
        { $set: { token: encryptSecret(fresh.accessToken, deps.keyring), tokenExpiresAt: fresh.tokenExpiresAt, updatedAt: now } },
      )
      result.refreshed++
    } catch (err) {
      // Only a dead key means the person must reconnect. Other refusals, temporary platform errors and our
      // own mistakes (missing key, bad settings) leave the account alone and are retried tomorrow.
      if (!(err instanceof ProviderError) || err.providerCode !== 'token_invalid') {
        deps.logger.warn({ err, accountId: account._id.toHexString() }, 'token refresh failed; will retry tomorrow')
        result.skipped++
        continue
      }
      await accounts.updateOne(
        { _id: account._id, status: 'active' },
        { $set: { status: 'expired', lastError: err.providerCode, updatedAt: now } },
      )
      deps.logger.warn({ err, accountId: account._id.toHexString() }, 'access expired; the workspace must reconnect')
      result.expired++
    }
  }
  return result
}
