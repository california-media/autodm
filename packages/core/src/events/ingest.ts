import type { DataAccess } from '../data/access.ts'
import type { ObjectId } from '../db/index.ts'
import { UnauthorizedError, ValidationError } from '../errors.ts'
import type { Logger } from '../log.ts'
import { dedupeKeyFor } from '../providers/events.ts'
import type { NormalizedEvent } from '../providers/events.ts'
import type { SocialProvider } from '../providers/types.ts'
import type { JobQueue } from '../queue/types.ts'

export type WebhookEventStatus = 'received' | 'processed' | 'ignored' | 'failed'

export interface WebhookEventDoc {
  _id: ObjectId
  provider: string
  dedupeKey: string
  accountProviderId: string
  event: NormalizedEvent
  status: WebhookEventStatus
  receivedAt: Date
  enqueuedAt?: Date
  orgId?: ObjectId
  reason?: string
}

const DUPLICATE_KEY = 11000

/**
 * Spec §6.1 hot path: verify → normalize → persist (unique dedupe key) → enqueue → return.
 * Never acknowledges an event before it is durably stored; re-deliveries are counted, not re-processed.
 */
export async function ingestWebhook(
  deps: { data: DataAccess; queue: JobQueue; logger: Logger },
  provider: SocialProvider,
  req: { rawBody: string; headers: Headers },
): Promise<{ accepted: number; duplicates: number }> {
  if (!provider.verifyWebhook(req)) throw new UnauthorizedError('Invalid webhook signature')
  let payload: unknown
  try {
    payload = JSON.parse(req.rawBody)
  } catch {
    throw new ValidationError('Webhook body is not JSON')
  }

  const events = deps.data.system<Omit<WebhookEventDoc, '_id'> & { _id?: ObjectId }>('webhook_events')
  let accepted = 0
  let duplicates = 0

  for (const event of provider.normalizeWebhookEvent(payload)) {
    const dedupeKey = dedupeKeyFor(event)
    let eventId: ObjectId
    try {
      const res = await events.insertOne({
        provider: provider.id,
        dedupeKey,
        accountProviderId: event.accountProviderId,
        event,
        status: 'received',
        receivedAt: new Date(),
      })
      eventId = res.insertedId as ObjectId
      accepted++
    } catch (err) {
      if ((err as { code?: number }).code !== DUPLICATE_KEY) throw err
      duplicates++
      const existing = await events.findOne({ provider: provider.id, dedupeKey })
      // Stored before but never queued (e.g. the queue call failed last time): queue it now.
      if (!existing?._id || existing.enqueuedAt) continue
      eventId = existing._id
    }
    await deps.queue.enqueue({ type: 'event.process', payload: { eventId: eventId.toHexString() } })
    await events.updateOne({ _id: eventId }, { $set: { enqueuedAt: new Date() } })
  }

  if (accepted + duplicates > 0) deps.logger.debug({ provider: provider.id, accepted, duplicates }, 'webhook ingested')
  return { accepted, duplicates }
}
