import type { Db } from 'mongodb'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createDataAccess } from '../data/access.ts'
import type { DataAccess } from '../data/access.ts'
import { closeMongo } from '../db/index.ts'
import { loadEnv } from '../env.ts'
import { UnauthorizedError, ValidationError } from '../errors.ts'
import { createLogger } from '../log.ts'
import { createMockProvider, signMockPayload } from '../providers/mock.ts'
import type { JobQueue, QueueJob } from '../queue/types.ts'
import { getTestDb } from '../testing/mongo.ts'
import { ingestWebhook } from './ingest.ts'

const env = loadEnv({
  APP_ORIGIN: 'https://app.example.test',
  API_ORIGIN: 'https://api.example.test',
  MONGODB_URI: 'mongodb://x',
  BETTER_AUTH_SECRET: 's'.repeat(32),
  TOKEN_ENCRYPTION_KEYS: `k1:${Buffer.alloc(32, 1).toString('base64')}`,
  ENABLE_MOCK_PROVIDER: 'true',
})
const provider = createMockProvider(env)
const logger = createLogger({ level: 'fatal' })
let db: Db
let data: DataAccess
const jobs: QueueJob[] = []
const queue: JobQueue = {
  enqueue: async (job) => {
    jobs.push(job)
  },
  enqueueBatch: async (batch) => {
    jobs.push(...batch)
  },
}

function comment(id: string, text = 'PRICE') {
  const rawBody = JSON.stringify({
    object: 'instagram',
    entry: [{ id: 'mock:maya', time: 1_764_000_000, changes: [{ field: 'comments', value: { from: { id: 'u1', username: 'ana' }, media: { id: 'mock_post_1' }, id, text } }] }],
  })
  return { rawBody, headers: new Headers({ 'x-hub-signature-256': signMockPayload(rawBody, env) }) }
}

beforeAll(async () => {
  db = await getTestDb()
  const { ensureIndexes } = await import('../db/indexes.ts')
  await ensureIndexes(db)
  data = await createDataAccess(async () => db)
})
afterAll(closeMongo)

describe('ingestWebhook', () => {
  it('stores each event once and queues it for processing', async () => {
    jobs.length = 0
    expect(await ingestWebhook({ data, queue, logger }, provider, comment('c_1'))).toEqual({ accepted: 1, duplicates: 0 })
    const stored = await db.collection('webhook_events').findOne({ dedupeKey: 'comment:c_1' })
    expect(stored).toMatchObject({ provider: 'mock', accountProviderId: 'mock:maya', status: 'received' })
    expect(stored?.enqueuedAt).toBeInstanceOf(Date)
    expect(jobs).toEqual([{ type: 'event.process', payload: { eventId: stored?._id.toHexString() } }])
  })

  it('ignores re-deliveries of the same event', async () => {
    jobs.length = 0
    expect(await ingestWebhook({ data, queue, logger }, provider, comment('c_1'))).toEqual({ accepted: 0, duplicates: 1 })
    expect(jobs).toHaveLength(0)
    expect(await db.collection('webhook_events').countDocuments({ dedupeKey: 'comment:c_1' })).toBe(1)
  })

  it('re-queues a stored event that never made it onto the queue', async () => {
    await ingestWebhook({ data, queue, logger }, provider, comment('c_2'))
    await db.collection('webhook_events').updateOne({ dedupeKey: 'comment:c_2' }, { $unset: { enqueuedAt: '' } })
    jobs.length = 0
    await ingestWebhook({ data, queue, logger }, provider, comment('c_2'))
    expect(jobs).toHaveLength(1)
  })

  it('rejects bad signatures and malformed bodies', async () => {
    const forged = comment('c_3')
    await expect(
      ingestWebhook({ data, queue, logger }, provider, { rawBody: forged.rawBody.replace('PRICE', 'FREE'), headers: forged.headers }),
    ).rejects.toBeInstanceOf(UnauthorizedError)
    const rawBody = '{not json'
    await expect(
      ingestWebhook({ data, queue, logger }, provider, { rawBody, headers: new Headers({ 'x-hub-signature-256': signMockPayload(rawBody, env) }) }),
    ).rejects.toBeInstanceOf(ValidationError)
  })

  it('leaves a trace when a delivery is refused or carries nothing AutoDM can use (live debugging)', async () => {
    const warn = vi.fn()
    const info = vi.fn()
    const traced = { ...logger, warn, info, debug: vi.fn() } as unknown as typeof logger
    const bad = { rawBody: '{"object":"instagram","entry":[]}', headers: new Headers({ 'x-hub-signature-256': 'sha256=deadbeef' }) }
    await expect(ingestWebhook({ data, queue, logger: traced }, provider, bad)).rejects.toThrow(/signature/)
    expect(warn).toHaveBeenCalledWith(expect.objectContaining({ provider: provider.id, signed: true }), expect.stringMatching(/signature/))
    const empty = '{"object":"instagram","entry":[{"id":"x","changes":[{"field":"story_insights","value":{}}]}]}'
    await ingestWebhook({ data, queue, logger: traced }, provider, { rawBody: empty, headers: new Headers({ 'x-hub-signature-256': signMockPayload(empty, env) }) })
    expect(info).toHaveBeenCalledWith(expect.objectContaining({ provider: provider.id, accepted: 0, fields: ['story_insights'] }), expect.any(String))
  })
})
