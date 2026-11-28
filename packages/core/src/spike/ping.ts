import type { SpikePing } from '@autodm/shared'
import { z } from 'zod'
import { ObjectId, systemCollection } from '../db/index.ts'
import type { Db } from '../db/index.ts'
import { NonRetryableJobError } from '../errors.ts'
import type { JobQueue } from '../queue/types.ts'

/** Deploy-spike only: measures API → queue → worker latency. */
interface SpikePingDoc {
  _id: ObjectId
  sentAt: Date
  processedAt: Date | null
  createdAt: Date
}

const OBJECT_ID_HEX = /^[0-9a-f]{24}$/i
const payloadSchema = z.object({ id: z.string().regex(OBJECT_ID_HEX) })

const pings = (db: Db) => systemCollection<SpikePingDoc>(db, 'spike_pings')

export async function createSpikePing(db: Db, queue: JobQueue, now = new Date()): Promise<{ id: string }> {
  const _id = new ObjectId()
  await pings(db).insertOne({ _id, sentAt: now, processedAt: null, createdAt: now })
  await queue.enqueue({ type: 'spike.ping', payload: { id: _id.toHexString() } })
  return { id: _id.toHexString() }
}

export async function handleSpikePing(db: Db, payload: unknown, now = new Date()): Promise<void> {
  const parsed = payloadSchema.safeParse(payload)
  if (!parsed.success) throw new NonRetryableJobError('Malformed spike.ping payload', parsed.error)
  await pings(db).updateOne(
    { _id: new ObjectId(parsed.data.id), processedAt: null },
    { $set: { processedAt: now } },
  )
}

export async function getSpikePing(db: Db, id: string): Promise<SpikePing | null> {
  if (!OBJECT_ID_HEX.test(id)) return null
  const doc = await pings(db).findOne({ _id: new ObjectId(id) })
  if (!doc) return null
  return {
    id,
    sentAt: doc.sentAt.toISOString(),
    processedAt: doc.processedAt?.toISOString() ?? null,
    latencyMs: doc.processedAt ? doc.processedAt.getTime() - doc.sentAt.getTime() : null,
  }
}
