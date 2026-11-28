import type { Db } from 'mongodb'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { closeMongo } from '../db/client.ts'
import { createLogger } from '../log.ts'
import { InlineQueue } from '../queue/inline.ts'
import { getTestDb } from '../testing/mongo.ts'
import { createSpikePing, getSpikePing, handleSpikePing } from './ping.ts'

let db: Db
let queue: InlineQueue

beforeAll(async () => {
  db = await getTestDb()
  queue = new InlineQueue(() => ({ 'spike.ping': (job) => handleSpikePing(db, job.payload) }), {
    logger: createLogger({ level: 'fatal' }),
  })
})
afterAll(closeMongo)

describe('spike ping', () => {
  it('records the round trip through the queue', async () => {
    const { id } = await createSpikePing(db, queue)
    expect((await getSpikePing(db, id))?.processedAt).toBeNull()
    await queue.drain()
    const ping = await getSpikePing(db, id)
    expect(ping?.processedAt).not.toBeNull()
    expect(ping?.latencyMs).toBeGreaterThanOrEqual(0)
  })

  it('is idempotent when the same message is delivered twice', async () => {
    const { id } = await createSpikePing(db, queue)
    await queue.drain()
    const first = await getSpikePing(db, id)
    await handleSpikePing(db, { id }, new Date(Date.now() + 60_000))
    expect((await getSpikePing(db, id))?.processedAt).toBe(first?.processedAt)
  })

  it('returns null for unknown or malformed ids', async () => {
    expect(await getSpikePing(db, 'not-an-id')).toBeNull()
    expect(await getSpikePing(db, '0123456789abcdef01234567')).toBeNull()
  })
})
