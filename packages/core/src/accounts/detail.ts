import type { AccountDetail, OutboxItem } from '@autodm/shared'
import { ObjectId } from '../db/index.ts'
import type { TenantScope } from '../db/index.ts'
import { NotFoundError } from '../errors.ts'
import type { CommentDoc } from '../events/process.ts'
import type { SocialPostDoc } from '../posts/sync.ts'
import { listPracticeOutbox } from '../practice/outbox.ts'
import type { PracticeOutboxDoc } from '../practice/outbox.ts'
import type { ContactDoc } from '../events/process.ts'
import { missedMessagesFilter } from '../engine/retry.ts'
import type { RunDoc } from '../engine/types.ts'
import { accountHealth } from './health.ts'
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
  const now = new Date()
  const [posts, comments, outbox, latest, missedMessages] = await Promise.all([
    scope.collection<SocialPostDoc>('social_posts').find({ accountId: account._id }).sort({ postedAt: -1 }).limit(24).toArray(),
    scope.collection<CommentDoc>('comments').find({ accountId: account._id }).sort({ createdAt: -1, _id: -1 }).limit(30).toArray(),
    account.provider === 'mock' ? listPracticeOutbox(scope, account._id, 30) : Promise.resolve([]),
    scope.collection<CommentDoc>('comments').find({ accountId: account._id }, { projection: { receivedAt: 1 } }).sort({ receivedAt: -1 }).limit(1).toArray(),
    scope.collection<RunDoc>('automation_runs').countDocuments(missedMessagesFilter(account._id, now)),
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
    outbox: await withRecipients(scope, account._id, outbox),
    health: accountHealth(account, latest[0]?.receivedAt ?? null, now, missedMessages),
  }
}

/** Who each practice send went to: replies name a comment, messages name a person. */
async function withRecipients(scope: TenantScope, accountId: ObjectId, outbox: PracticeOutboxDoc[]): Promise<OutboxItem[]> {
  const commentIds = outbox.filter((o) => o.kind !== 'dm').map((o) => o.to)
  const userIds = outbox.filter((o) => o.kind === 'dm').map((o) => o.to)
  const [comments, contacts] = await Promise.all([
    commentIds.length
      ? scope.collection<CommentDoc>('comments').find({ accountId, providerCommentId: { $in: commentIds } }, { projection: { providerCommentId: 1, author: 1 } }).toArray()
      : Promise.resolve([]),
    userIds.length
      ? scope.collection<ContactDoc>('contacts').find({ accountId, providerUserId: { $in: userIds } }, { projection: { providerUserId: 1, username: 1 } }).toArray()
      : Promise.resolve([]),
  ])
  const byComment = new Map(comments.map((c) => [c.providerCommentId, c.author.username]))
  const byUser = new Map(contacts.map((c) => [c.providerUserId, c.username]))
  return outbox.map((o) => ({
    id: o._id.toHexString(),
    kind: o.kind,
    to: o.to,
    recipient: (o.kind === 'dm' ? byUser.get(o.to) : byComment.get(o.to)) ?? null,
    text: o.text,
    quickReplies: o.quickReplies ?? null,
    buttons: o.buttons ?? null,
    createdAt: o.createdAt.toISOString(),
  }))
}
