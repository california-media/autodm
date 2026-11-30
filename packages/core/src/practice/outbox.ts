import type { ObjectId, TenantDoc, TenantScope } from '../db/index.ts'
import type { OutboundMessage } from '../providers/types.ts'

export type PracticeSendKind = 'public_reply' | 'private_reply' | 'dm'

export type PracticeOutboxDoc = TenantDoc & {
  accountId: ObjectId
  kind: PracticeSendKind
  /** Comment id (replies) or recipient id (messages). */
  to: string
  text: string
  quickReplies: OutboundMessage['quickReplies'] | null
  buttons?: OutboundMessage['buttons'] | null
  createdAt: Date
}

const outbox = (scope: TenantScope) => scope.collection<PracticeOutboxDoc>('practice_outbox')

/** What the practice account "sent" — shown to the owner instead of reaching a real platform. */
export async function recordPracticeSend(
  scope: TenantScope,
  accountId: ObjectId,
  send: { kind: PracticeSendKind; to: string; message: OutboundMessage },
): Promise<ObjectId> {
  return outbox(scope).insertOne({
    accountId,
    kind: send.kind,
    to: send.to,
    text: send.message.text,
    quickReplies: send.message.quickReplies ?? null,
    buttons: send.message.buttons ?? null,
    createdAt: new Date(),
  })
}

export async function listPracticeOutbox(scope: TenantScope, accountId: ObjectId, limit = 50): Promise<PracticeOutboxDoc[]> {
  return outbox(scope).find({ accountId }).sort({ _id: -1 }).limit(limit).toArray()
}

/** Practice "Follow, then tap": the person now follows the account (read by the practice follow check). */
export async function markPracticeFollowing(scope: TenantScope, accountId: ObjectId, username: string): Promise<void> {
  await scope
    .collection<TenantDoc & { accountId: ObjectId; providerUserId: string; practiceFollowing?: boolean }>('contacts')
    .updateOne({ accountId, providerUserId: `practice_${username}` }, { $set: { practiceFollowing: true } })
}
