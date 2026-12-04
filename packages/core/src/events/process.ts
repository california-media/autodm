import type { DataAccess } from '../data/access.ts'
import { ObjectId } from '../db/index.ts'
import type { TenantDoc, TenantScope } from '../db/index.ts'
import { NonRetryableJobError } from '../errors.ts'
import type { Logger } from '../log.ts'
import type { NormalizedEvent } from '../providers/events.ts'
import type { WebhookEventDoc } from './ingest.ts'

export type CommentDoc = TenantDoc & {
  accountId: ObjectId
  postId: string | null
  providerCommentId: string
  parentId: string | null
  author: { providerUserId: string; username: string | null }
  text: string
  isOwn: boolean
  createdAt: Date
  receivedAt: Date
}

export type ContactDoc = TenantDoc & {
  accountId: ObjectId
  provider: string
  providerUserId: string
  username: string | null
  /** The platform's conversation with this person, remembered by the tap check (finding it is slow). */
  conversationId?: string
  /** When the tap check last read that conversation. */
  lastTapCheckAt?: Date
  stage: 'new' | 'interested' | 'qualified' | 'converted' | 'lost'
  tags: string[]
  source: { postId: string | null; commentId: string | null }
  firstSeenAt: Date
  lastSeenAt: Date
  lastInboundAt?: Date
}

export interface ProcessResult {
  status: 'processed' | 'ignored'
  event: NormalizedEvent
  orgId?: ObjectId
  accountId?: ObjectId
  commentId?: ObjectId
  contactId?: ObjectId
  /** The account's own comment (never starts automations). */
  isOwn?: boolean
}

const OBJECT_ID_HEX = /^[0-9a-f]{24}$/i

async function upsertContact(
  scope: TenantScope,
  accountId: ObjectId,
  event: NormalizedEvent,
  opts: { inbound: boolean },
): Promise<ObjectId | undefined> {
  const contacts = scope.collection<ContactDoc>('contacts')
  const filter = { accountId, providerUserId: event.actor.providerUserId }
  await contacts.updateOne(
    filter,
    {
      $setOnInsert: {
        provider: event.provider,
        stage: 'new',
        tags: [],
        source: { postId: event.postId ?? null, commentId: event.kind === 'comment' ? event.objectId : null },
        firstSeenAt: event.occurredAt,
      },
      $max: { lastSeenAt: event.occurredAt, ...(opts.inbound ? { lastInboundAt: event.occurredAt } : {}) },
      ...(event.actor.username ? { $set: { username: event.actor.username } } : {}),
    },
    { upsert: true },
  )
  return (await contacts.findOne(filter, { projection: { _id: 1 } }))?._id
}

/**
 * Instagram identifies the same account by two ids (the webhook `user_id` and the app-scoped `id`) and
 * comment authors by either. Treat a match on either id, or on the username, as the account itself so
 * its own replies never trigger automations (reply loops).
 */
function isOwnActor(
  actor: { providerUserId: string; username?: string },
  accountProviderId: string,
  account: { providerScopedId?: string; username?: string },
): boolean {
  if (actor.providerUserId === accountProviderId) return true
  if (account.providerScopedId && actor.providerUserId === account.providerScopedId) return true
  return Boolean(actor.username && account.username && actor.username.toLowerCase() === account.username.toLowerCase())
}

/**
 * Stored webhook event → workspace data (spec §10.2 steps 1–2). Idempotent: a re-run finds the
 * same comment and contact. The automation engine (Phase 4) consumes the result.
 */
export async function processEvent(deps: { data: DataAccess; logger: Logger }, eventId: string): Promise<ProcessResult> {
  if (!OBJECT_ID_HEX.test(eventId)) throw new NonRetryableJobError('Bad event id')
  const events = deps.data.system<WebhookEventDoc>('webhook_events')
  const stored = await events.findOne({ _id: new ObjectId(eventId) })
  if (!stored) throw new NonRetryableJobError('Event not found (expired?)')
  const event = stored.event

  const finish = async (status: ProcessResult['status'], extra: Partial<WebhookEventDoc> & { reason?: string } = {}) => {
    await events.updateOne({ _id: stored._id }, { $set: { status, ...extra } })
  }

  // Which workspace owns this account? Existence lookup across workspaces, returning ids only.
  const db = await deps.data.db()
  const account = await db
    .collection<{ _id: ObjectId; orgId: ObjectId; providerScopedId?: string; username?: string }>('social_accounts')
    .findOne(
      { provider: event.provider, providerAccountId: event.accountProviderId },
      { projection: { _id: 1, orgId: 1, providerScopedId: 1, username: 1 } },
    )
  if (!account) {
    await finish('ignored', { reason: 'unknown_account' })
    return { status: 'ignored', event }
  }

  const scope = deps.data.forOrg(account.orgId)
  const base = { event, orgId: account.orgId, accountId: account._id }
  const fromAccount = isOwnActor(event.actor, event.accountProviderId, account)

  if (event.isEcho || (fromAccount && event.kind !== 'comment')) {
    await finish('ignored', { orgId: account.orgId, reason: 'echo' })
    return { status: 'ignored', ...base }
  }

  if (event.kind === 'comment') {
    const comments = scope.collection<CommentDoc>('comments')
    const filter = { accountId: account._id, providerCommentId: event.objectId }
    await comments.updateOne(
      filter,
      {
        $setOnInsert: {
          postId: event.postId ?? null,
          parentId: event.parentId ?? null,
          author: { providerUserId: event.actor.providerUserId, username: event.actor.username ?? null },
          text: event.text ?? '',
          isOwn: fromAccount,
          createdAt: event.occurredAt,
          receivedAt: stored.receivedAt,
        },
      },
      { upsert: true },
    )
    const commentId = (await comments.findOne(filter, { projection: { _id: 1 } }))?._id
    // The account's own replies are kept for context but never become contacts or trigger anything.
    const contactId = fromAccount ? undefined : await upsertContact(scope, account._id, event, { inbound: false })
    await finish('processed', { orgId: account.orgId })
    return { status: 'processed', ...base, isOwn: fromAccount, ...(commentId ? { commentId } : {}), ...(contactId ? { contactId } : {}) }
  }

  if (event.kind === 'dm' || event.kind === 'postback') {
    // Inbound message or button tap: opens the platform's 24-hour messaging window (spec §10.3).
    const contactId = await upsertContact(scope, account._id, event, { inbound: true })
    await finish('processed', { orgId: account.orgId })
    return { status: 'processed', ...base, ...(contactId ? { contactId } : {}) }
  }

  // Read receipts: nothing to store until the inbox exists (Phase 5).
  await finish('processed', { orgId: account.orgId })
  return { status: 'processed', ...base }
}
