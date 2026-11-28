import type { DataAccess } from '../data/access.ts'
import type { ObjectId } from '../db/index.ts'
import type { Env } from '../env.ts'
import type { Logger } from '../log.ts'
import { syncPosts } from '../posts/sync.ts'
import { getProvider } from '../providers/registry.ts'
import { decryptSecret } from '../security/crypto.ts'
import type { Keyring } from '../security/crypto.ts'
import type { SocialAccountDoc } from './service.ts'

/** After connecting: ask the platform to send events (best effort), then load recent posts. */
export async function setupConnectedAccount(
  deps: { data: DataAccess; env: Env; keyring: Keyring; logger: Logger },
  orgId: ObjectId,
  accountId: ObjectId,
): Promise<void> {
  const scope = deps.data.forOrg(orgId)
  const account = await scope.collection<SocialAccountDoc>('social_accounts').findOne({ _id: accountId })
  if (!account) return
  try {
    await getProvider(deps.env, account.provider).subscribeToWebhooks({
      providerAccountId: account.providerAccountId,
      accessToken: decryptSecret(account.token, deps.keyring),
    })
  } catch (err) {
    deps.logger.warn({ err, provider: account.provider }, 'webhook subscription failed; comments may not arrive until reconnect')
  }
  await syncPosts(deps, scope, account._id)
}
