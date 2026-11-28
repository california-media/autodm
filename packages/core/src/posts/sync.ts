import type { SocialAccountDoc } from '../accounts/service.ts'
import type { DataAccess } from '../data/access.ts'
import type { ObjectId, TenantDoc, TenantScope } from '../db/index.ts'
import type { Env } from '../env.ts'
import { NotFoundError } from '../errors.ts'
import { getProvider } from '../providers/registry.ts'
import type { ProviderPost } from '../providers/types.ts'
import { decryptSecret } from '../security/crypto.ts'
import type { Keyring } from '../security/crypto.ts'

export type SocialPostDoc = TenantDoc & Omit<ProviderPost, never> & { accountId: ObjectId; syncedAt: Date }

/** Fetches the account's recent posts and Reels and stores them (idempotent upserts). */
export async function syncPosts(
  deps: { data: DataAccess; env: Env; keyring: Keyring },
  scope: TenantScope,
  accountId: ObjectId,
): Promise<number> {
  const account = await scope.collection<SocialAccountDoc>('social_accounts').findOne({ _id: accountId })
  if (!account) throw new NotFoundError('Account not found')
  const provider = getProvider(deps.env, account.provider)
  const posts = await provider.getPosts(
    { providerAccountId: account.providerAccountId, accessToken: decryptSecret(account.token, deps.keyring), scope, accountId },
    { limit: 25 },
  )
  const collection = scope.collection<SocialPostDoc>('social_posts')
  const syncedAt = new Date()
  for (const p of posts) {
    await collection.updateOne(
      { accountId, providerPostId: p.providerPostId },
      { $set: { kind: p.kind, caption: p.caption, thumbnailUrl: p.thumbnailUrl, permalink: p.permalink, postedAt: p.postedAt, syncedAt } },
      { upsert: true },
    )
  }
  return posts.length
}
