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
    createdAt: new Date(),
  })
}

export async function listPracticeOutbox(scope: TenantScope, accountId: ObjectId, limit = 50): Promise<PracticeOutboxDoc[]> {
  return outbox(scope).find({ accountId }).sort({ _id: -1 }).limit(limit).toArray()
}
