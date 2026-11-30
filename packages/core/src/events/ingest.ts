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
  if (!provider.verifyWebhook(req)) {
    // Never log the body or the signature itself; whether one was sent is enough to diagnose.
    deps.logger.warn({ provider: provider.id, signed: req.headers.has('x-hub-signature-256') }, 'webhook signature did not match; delivery refused')
    throw new UnauthorizedError('Invalid webhook signature')
  }
  let payload: unknown
  try {
    payload = JSON.parse(req.rawBody)
  } catch {
    throw new ValidationError('Webhook body is not JSON')
  }

  const { accepted, duplicates } = await storeEvents(deps, provider.id, provider.normalizeWebhookEvent(payload))

  // Which fields arrived (names only), so a delivery that carried nothing usable is visible in the log.
  const fields = webhookFields(payload)
  deps.logger.info({ provider: provider.id, accepted, duplicates, fields }, accepted + duplicates > 0 ? 'webhook ingested' : 'webhook had no events AutoDM uses')
  return { accepted, duplicates }
}

function webhookFields(payload: unknown): string[] {
  const entries = (payload as { entry?: unknown[] } | null)?.entry
  if (!Array.isArray(entries)) return []
  const names = new Set<string>()
  for (const entry of entries) {
    const e = entry as { changes?: { field?: unknown }[]; messaging?: unknown[] }
    for (const change of e.changes ?? []) if (typeof change.field === 'string') names.add(change.field)
    if (Array.isArray(e.messaging) && e.messaging.length) names.add('messaging')
  }
  return [...names]
}

/**
 * Persist events once each (unique dedupe key) and queue them for processing. Shared by webhooks and
 * the comment check, so the same comment arriving both ways is handled once.
 */
export async function storeEvents(
  deps: { data: DataAccess; queue: JobQueue },
  providerId: string,
  normalized: NormalizedEvent[],
): Promise<{ accepted: number; duplicates: number }> {
  const events = deps.data.system<Omit<WebhookEventDoc, '_id'> & { _id?: ObjectId }>('webhook_events')
  let accepted = 0
  let duplicates = 0

  for (const event of normalized) {
    const dedupeKey = dedupeKeyFor(event)
    let eventId: ObjectId
    try {
      const res = await events.insertOne({
        provider: providerId,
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
      const existing = await events.findOne({ provider: providerId, dedupeKey })
      // Stored before but never queued (e.g. the queue call failed last time): queue it now.
      if (!existing?._id || existing.enqueuedAt) continue
      eventId = existing._id
    }
    await deps.queue.enqueue({ type: 'event.process', payload: { eventId: eventId.toHexString() } })
    await events.updateOne({ _id: eventId }, { $set: { enqueuedAt: new Date() } })
  }

  return { accepted, duplicates }
}
