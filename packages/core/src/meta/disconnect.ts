import { disconnectAccount } from '../accounts/service.ts'
import type { AccountsDeps } from '../accounts/service.ts'
import type { ObjectId } from '../db/index.ts'
import { randomToken } from '../security/random.ts'

interface DeletionRequestDoc {
  _id: string
  userId: string
  /** not_found: no connected account matched, so nothing was stored (or it was already deleted). */
  status: 'completed' | 'not_found'
  createdAt: Date
}

/** Everything stored about an account's audience and activity, removed when its owner asks Meta to delete their data. */
const ACCOUNT_DATA = ['comments', 'contacts', 'social_posts', 'practice_outbox'] as const

/**
 * Meta told us an Instagram user removed AutoDM (deauthorize) or asked for their data to be deleted:
 * disconnect that account in every workspace (deleting its stored access key). For a deletion request,
 * also delete the account's comments, contacts, posts, practice messages and stored platform events.
 * Meta may send either of the account's two ids, so both are matched. Returns how many accounts were removed.
 */
export async function disconnectInstagramUser(
  deps: AccountsDeps,
  igUserId: string,
  reason: 'deauthorized' | 'data_deletion',
): Promise<number> {
  const db = await deps.data.db()
  const found = await db
    .collection<{ _id: ObjectId; orgId: ObjectId; providerAccountId: string }>('social_accounts')
    .find(
      { provider: 'instagram', $or: [{ providerAccountId: igUserId }, { providerScopedId: igUserId }, { providerTokenOwnerId: igUserId }] },
      { projection: { _id: 1, orgId: 1, providerAccountId: 1 } },
    )
    .toArray()
  for (const account of found) {
    const scope = deps.data.forOrg(account.orgId)
    await disconnectAccount(
      { ...deps, provider: () => null }, // access was already withdrawn on Meta's side; nothing to revoke
      scope,
      account._id.toHexString(),
      { id: null, type: 'system' },
      reason,
    )
    if (reason === 'data_deletion') {
      for (const name of ACCOUNT_DATA) await scope.collection(name).deleteMany({ accountId: account._id })
      await deps.data.system('webhook_events').deleteMany({ provider: 'instagram', accountProviderId: account.providerAccountId })
    }
  }
  return found.length
}

export async function recordDeletionRequest(deps: Pick<AccountsDeps, 'data'>, igUserId: string, found: number): Promise<string> {
  const code = randomToken(16)
  await deps.data
    .system<DeletionRequestDoc>('meta_deletion_requests')
    .insertOne({ _id: code, userId: igUserId, status: found > 0 ? 'completed' : 'not_found', createdAt: new Date() })
  return code
}

export async function deletionRequestStatus(
  deps: Pick<AccountsDeps, 'data'>,
  code: string,
): Promise<{ code: string; status: DeletionRequestDoc['status'] } | null> {
  const doc = await deps.data.system<DeletionRequestDoc>('meta_deletion_requests').findOne({ _id: code })
  return doc ? { code: doc._id, status: doc.status } : null
}
