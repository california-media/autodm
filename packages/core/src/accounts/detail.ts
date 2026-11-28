import type { AccountDetail } from '@autodm/shared'
import { ObjectId } from '../db/index.ts'
import type { TenantScope } from '../db/index.ts'
import { NotFoundError } from '../errors.ts'
import type { CommentDoc } from '../events/process.ts'
import type { SocialPostDoc } from '../posts/sync.ts'
import { listPracticeOutbox } from '../practice/outbox.ts'
import { toConnectedAccount } from './service.ts'
import type { SocialAccountDoc } from './service.ts'

const OBJECT_ID_HEX = /^[0-9a-f]{24}$/i

export async function findAccount(scope: TenantScope, id: string): Promise<SocialAccountDoc> {
  const doc = OBJECT_ID_HEX.test(id) ? await scope.collection<SocialAccountDoc>('social_accounts').findOne({ _id: new ObjectId(id) }) : null
  if (!doc) throw new NotFoundError('Account not found')
  return doc
}

/** Everything the account page shows: posts, the newest comments and (practice) what AutoDM "sent". */
export async function getAccountDetail(scope: TenantScope, id: string): Promise<AccountDetail> {
  const account = await findAccount(scope, id)
  const [posts, comments, outbox] = await Promise.all([
    scope.collection<SocialPostDoc>('social_posts').find({ accountId: account._id }).sort({ postedAt: -1 }).limit(24).toArray(),
    scope.collection<CommentDoc>('comments').find({ accountId: account._id }).sort({ createdAt: -1, _id: -1 }).limit(30).toArray(),
    account.provider === 'mock' ? listPracticeOutbox(scope, account._id, 30) : Promise.resolve([]),
  ])
  return {
    account: toConnectedAccount(account),
    practice: account.provider === 'mock',
    posts: posts.map((p) => ({
      id: p._id.toHexString(),
      providerPostId: p.providerPostId,
      kind: p.kind,
      caption: p.caption,
      thumbnailUrl: p.thumbnailUrl,
      permalink: p.permalink,
      postedAt: p.postedAt.toISOString(),
    })),
    comments: comments.map((c) => ({
      id: c._id.toHexString(),
      postId: c.postId,
      author: { username: c.author.username },
      text: c.text,
      isOwn: c.isOwn,
      createdAt: c.createdAt.toISOString(),
    })),
    outbox: outbox.map((o) => ({ id: o._id.toHexString(), kind: o.kind, to: o.to, text: o.text, createdAt: o.createdAt.toISOString() })),
  }
}
