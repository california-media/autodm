import type { Db } from 'mongodb'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createDataAccess } from '../data/access.ts'
import type { DataAccess } from '../data/access.ts'
import { closeMongo, ensureIndexes, ObjectId } from '../db/index.ts'
import { loadEnv } from '../env.ts'
import { createLogger } from '../log.ts'
import { createMockProvider, signMockPayload } from '../providers/mock.ts'
import type { JobQueue } from '../queue/types.ts'
import { encryptSecret, parseKeyring } from '../security/crypto.ts'
import { getTestDb } from '../testing/mongo.ts'
import { syncPosts } from '../posts/sync.ts'
import { ingestWebhook } from './ingest.ts'
import { processEvent } from './process.ts'

const env = loadEnv({
  APP_ORIGIN: 'https://app.example.test',
  API_ORIGIN: 'https://api.example.test',
  MONGODB_URI: 'mongodb://x',
  BETTER_AUTH_SECRET: 's'.repeat(32),
  TOKEN_ENCRYPTION_KEYS: `k1:${Buffer.alloc(32, 1).toString('base64')}`,
  ENABLE_MOCK_PROVIDER: 'true',
})
const keyring = parseKeyring(env.TOKEN_ENCRYPTION_KEYS)
const provider = createMockProvider(env)
const logger = createLogger({ level: 'fatal' })
const ACCOUNT = 'mock:maya'
let db: Db
let data: DataAccess
const orgId = new ObjectId()
let accountId: ObjectId
const queued: string[] = []
const queue: JobQueue = {
  enqueue: async (job) => {
    queued.push((job.payload as { eventId: string }).eventId)
  },
  enqueueBatch: async () => {},
}

async function deliver(payloadEntry: Record<string, unknown>): Promise<string> {
  queued.length = 0
  const rawBody = JSON.stringify({ object: 'instagram', entry: [{ id: ACCOUNT, time: 1_764_000_000, ...payloadEntry }] })
  await ingestWebhook({ data, queue, logger }, provider, { rawBody, headers: new Headers({ 'x-hub-signature-256': signMockPayload(rawBody, env) }) })
  return queued[0] ?? ''
}
const commentEntry = (id: string, from: { id: string; username?: string }, text = 'PRICE') => ({
  changes: [{ field: 'comments', value: { from, media: { id: 'mock_post_1' }, id, text } }],
})

beforeAll(async () => {
  db = await getTestDb()
  await ensureIndexes(db)
  data = await createDataAccess(async () => db)
  accountId = await data.forOrg(orgId).collection('social_accounts').insertOne({
    provider: 'mock',
    providerAccountId: ACCOUNT,
    username: 'maya',
    displayName: 'maya',
    avatarUrl: null,
    status: 'active',
    scopes: [],
    token: encryptSecret('tok', keyring),
    tokenExpiresAt: null,
    connectedAt: new Date(),
    connectedBy: 'u',
    updatedAt: new Date(),
  } as never)
})
afterAll(closeMongo)

describe('processEvent', () => {
  it('turns a comment into a stored comment and a new contact', async () => {
    const eventId = await deliver(commentEntry('c_1', { id: 'u_ana', username: 'ana' }))
    const result = await processEvent({ data, logger }, eventId)
    expect(result.status).toBe('processed')
    const comment = await db.collection('comments').findOne({ providerCommentId: 'c_1' })
    expect(comment).toMatchObject({ orgId, accountId, postId: 'mock_post_1', text: 'PRICE', isOwn: false, author: { providerUserId: 'u_ana', username: 'ana' } })
    const contact = await db.collection('contacts').findOne({ providerUserId: 'u_ana' })
    expect(contact).toMatchObject({ orgId, accountId, username: 'ana', stage: 'new', source: { postId: 'mock_post_1', commentId: 'c_1' } })
    expect((await db.collection('webhook_events').findOne({ _id: new ObjectId(eventId) }))?.status).toBe('processed')
  })

  it('is safe to run twice for the same event', async () => {
    const eventId = await deliver(commentEntry('c_2', { id: 'u_bo', username: 'bo' }))
    await processEvent({ data, logger }, eventId)
    await processEvent({ data, logger }, eventId)
    expect(await db.collection('comments').countDocuments({ providerCommentId: 'c_2' })).toBe(1)
    expect(await db.collection('contacts').countDocuments({ providerUserId: 'u_bo' })).toBe(1)
  })

  it("stores the account's own replies but never treats it as a contact", async () => {
    const eventId = await deliver(commentEntry('c_3', { id: ACCOUNT, username: 'maya' }, 'Sent you a DM!'))
    expect((await processEvent({ data, logger }, eventId)).status).toBe('processed')
    expect((await db.collection('comments').findOne({ providerCommentId: 'c_3' }))?.isOwn).toBe(true)
    expect(await db.collection('contacts').countDocuments({ providerUserId: ACCOUNT })).toBe(0)
  })

  it("recognises the account's own replies by its other id or its username too (final review #4)", async () => {
    await db.collection('social_accounts').updateOne({ _id: accountId }, { $set: { providerScopedId: 'scoped_77' } })
    const byScoped = await deliver(commentEntry('c_own2', { id: 'scoped_77', username: 'whoever' }, 'reply 1'))
    const byName = await deliver(commentEntry('c_own3', { id: 'some_other_id', username: 'Maya' }, 'reply 2'))
    await processEvent({ data, logger }, byScoped)
    await processEvent({ data, logger }, byName)
    expect((await db.collection('comments').findOne({ providerCommentId: 'c_own2' }))?.isOwn).toBe(true)
    expect((await db.collection('comments').findOne({ providerCommentId: 'c_own3' }))?.isOwn).toBe(true)
    expect(await db.collection('contacts').countDocuments({ providerUserId: { $in: ['scoped_77', 'some_other_id'] } })).toBe(0)
  })

  it('ignores echoes of messages the account sent', async () => {
    const eventId = await deliver({
      messaging: [{ sender: { id: ACCOUNT }, recipient: { id: 'u_ana' }, timestamp: 1_764_000_000_000, message: { mid: 'mid_echo', text: 'hi', is_echo: true } }],
    })
    const result = await processEvent({ data, logger }, eventId)
    expect(result.status).toBe('ignored')
    expect((await db.collection('webhook_events').findOne({ _id: new ObjectId(eventId) }))?.reason).toBe('echo')
  })

  it('ignores events for accounts no workspace has connected', async () => {
    queued.length = 0
    const rawBody = JSON.stringify({ object: 'instagram', entry: [{ id: 'mock:stranger', time: 1, ...commentEntry('c_9', { id: 'u_x' }) }] })
    await ingestWebhook({ data, queue, logger }, provider, { rawBody, headers: new Headers({ 'x-hub-signature-256': signMockPayload(rawBody, env) }) })
    const result = await processEvent({ data, logger }, queued[0] ?? '')
    expect(result.status).toBe('ignored')
    expect(await db.collection('comments').countDocuments({ providerCommentId: 'c_9' })).toBe(0)
  })

  it('opens the messaging window when someone messages the account', async () => {
    const eventId = await deliver({
      messaging: [{ sender: { id: 'u_ana' }, recipient: { id: ACCOUNT }, timestamp: 1_764_000_500_000, message: { mid: 'mid_1', text: 'hello' } }],
    })
    await processEvent({ data, logger }, eventId)
    const contact = await db.collection('contacts').findOne({ providerUserId: 'u_ana' })
    expect(contact?.lastInboundAt).toEqual(new Date(1_764_000_500_000))
  })
})

describe('syncPosts', () => {
  it('stores the account’s posts and is idempotent', async () => {
    const scope = data.forOrg(orgId)
    expect(await syncPosts({ data, env, keyring }, scope, accountId)).toBe(3)
    expect(await syncPosts({ data, env, keyring }, scope, accountId)).toBe(3)
    const posts = await db.collection('social_posts').find({ orgId, accountId }).sort({ postedAt: -1 }).toArray()
    expect(posts.map((p) => p.providerPostId)).toEqual(['mock_post_1', 'mock_post_2', 'mock_post_3'])
  })
})
