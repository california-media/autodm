import { disconnectAccount } from '../accounts/service.ts'
import type { AccountsDeps } from '../accounts/service.ts'
import type { ObjectId } from '../db/index.ts'
import { randomToken } from '../security/random.ts'

interface DeletionRequestDoc {
  _id: string
  userId: string
  status: 'completed'
  createdAt: Date
}

/**
 * Meta told us an Instagram user removed AutoDM (deauthorize) or asked for their data to be deleted:
 * disconnect that account in every workspace (deleting its stored access key). Returns how many were removed.
 */
export async function disconnectInstagramUser(
  deps: AccountsDeps,
  igUserId: string,
  reason: 'deauthorized' | 'data_deletion',
): Promise<number> {
  const db = await deps.data.db()
  const found = await db
    .collection<{ _id: ObjectId; orgId: ObjectId }>('social_accounts')
    .find({ provider: 'instagram', providerAccountId: igUserId }, { projection: { _id: 1, orgId: 1 } })
    .toArray()
  for (const account of found) {
    await disconnectAccount(
      { ...deps, provider: () => null }, // access was already withdrawn on Meta's side; nothing to revoke
      deps.data.forOrg(account.orgId),
      account._id.toHexString(),
      { id: null, type: 'system' },
      reason,
    )
  }
  return found.length
}

export async function recordDeletionRequest(deps: Pick<AccountsDeps, 'data'>, igUserId: string): Promise<string> {
  const code = randomToken(16)
  await deps.data
    .system<DeletionRequestDoc>('meta_deletion_requests')
    .insertOne({ _id: code, userId: igUserId, status: 'completed', createdAt: new Date() })
  return code
}

export async function deletionRequestStatus(
  deps: Pick<AccountsDeps, 'data'>,
  code: string,
): Promise<{ code: string; status: 'completed' } | null> {
  const doc = await deps.data.system<DeletionRequestDoc>('meta_deletion_requests').findOne({ _id: code })
  return doc ? { code: doc._id, status: doc.status } : null
}
