import type { Db } from 'mongodb'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createDataAccess } from '../data/access.ts'
import { closeMongo, ObjectId } from '../db/index.ts'
import { loadEnv } from '../env.ts'
import { CapabilityError } from '../errors.ts'
import { listPracticeOutbox } from '../practice/outbox.ts'
import { getTestDb } from '../testing/mongo.ts'
import { dedupeKeyFor } from './events.ts'
import { createMockProvider, signMockPayload } from './mock.ts'

const env = loadEnv({
  APP_ORIGIN: 'https://app.example.test',
  API_ORIGIN: 'https://api.example.test',
  MONGODB_URI: 'mongodb://x',
  BETTER_AUTH_SECRET: 's'.repeat(32),
  TOKEN_ENCRYPTION_KEYS: `k1:${Buffer.alloc(32, 1).toString('base64')}`,
  ENABLE_MOCK_PROVIDER: 'true',
})
const mock = createMockProvider(env)
let db: Db

beforeAll(async () => {
  db = await getTestDb()
})
afterAll(closeMongo)

describe('practice account posts', () => {
  it('has three sample posts, newest first, the same every time', async () => {
    const posts = await mock.getPosts({ providerAccountId: 'mock:maya', accessToken: 't' })
    expect(posts.map((p) => [p.providerPostId, p.kind])).toEqual([
      ['mock_post_1', 'reel'],
      ['mock_post_2', 'post'],
      ['mock_post_3', 'reel'],
    ])
    expect(posts[0]?.caption).toBe('New cupcake flavours 🧁')
    expect((posts[0]?.postedAt.getTime() ?? 0) > (posts[1]?.postedAt.getTime() ?? 0)).toBe(true)
  })
})

describe('practice account sends', () => {
  it('records replies and messages in the practice outbox instead of sending them', async () => {
    const data = await createDataAccess(async () => db)
    const scope = data.forOrg(new ObjectId())
    const accountId = new ObjectId()
    const ctx = { providerAccountId: 'mock:maya', accessToken: 't', scope, accountId }
    const reply = await mock.sendPublicCommentReply(ctx, 'c1', 'Sent you the details 💌')
    await mock.sendPrivateReply(ctx, 'c1', {
      text: 'Here is the price list',
      buttons: [
        { type: 'url', title: 'Visit profile', url: 'https://www.instagram.com/maya/' },
        { type: 'postback', title: 'Get link', payload: 'LINK' },
      ],
    })
    await mock.sendDirectMessage(ctx, 'u_happy', { text: 'Anything else?' })
    expect(reply.id).toMatch(/^mock_out_[0-9a-f]{24}$/)
    const outbox = await listPracticeOutbox(scope, accountId)
    expect(outbox.map((o) => [o.kind, o.to, o.text])).toEqual([
      ['dm', 'u_happy', 'Anything else?'],
      ['private_reply', 'c1', 'Here is the price list'],
      ['public_reply', 'c1', 'Sent you the details 💌'],
    ])
    expect(outbox[1]?.buttons).toEqual([
      { type: 'url', title: 'Visit profile', url: 'https://www.instagram.com/maya/' },
      { type: 'postback', title: 'Get link', payload: 'LINK' },
    ])
  })

  it('needs a workspace scope to record sends', async () => {
    await expect(mock.sendDirectMessage({ providerAccountId: 'mock:maya', accessToken: 't' }, 'u', { text: 'x' })).rejects.toThrow()
  })
})

describe('practice follow status', () => {
  it('only reports what it knows', async () => {
    const ctx = { providerAccountId: 'mock:maya', accessToken: 't' }
    expect(await mock.checkFollowStatus(ctx, 'jane_follower')).toBe('following')
    expect(await mock.checkFollowStatus(ctx, 'jane_nonfollower')).toBe('not_following')
    expect(await mock.checkFollowStatus(ctx, 'jane')).toBe('unknown')
  })
})

describe('practice webhooks', () => {
  const payload = {
    object: 'instagram',
    entry: [
      {
        id: 'mock:maya',
        time: 1_764_000_000,
        changes: [
          {
            field: 'comments',
            value: { from: { id: 'u_happy', username: 'happy.customer' }, media: { id: 'mock_post_1' }, id: 'c_1', text: 'PRICE please' },
          },
        ],
      },
    ],
  }

  it('verifies signed payloads and normalizes them like Instagram', () => {
    const rawBody = JSON.stringify(payload)
    const headers = new Headers({ 'x-hub-signature-256': signMockPayload(rawBody, env) })
    expect(mock.verifyWebhook({ rawBody, headers })).toBe(true)
    const [event] = mock.normalizeWebhookEvent(payload)
    expect(event).toMatchObject({
      provider: 'mock',
      accountProviderId: 'mock:maya',
      kind: 'comment',
      actor: { providerUserId: 'u_happy', username: 'happy.customer' },
      objectId: 'c_1',
      postId: 'mock_post_1',
      text: 'PRICE please',
      isEcho: false,
    })
    expect(event?.occurredAt.toISOString()).toBe(new Date(1_764_000_000 * 1000).toISOString())
    expect(dedupeKeyFor(event!)).toBe('comment:c_1')
  })

  it('rejects unsigned or tampered payloads', () => {
    const rawBody = JSON.stringify(payload)
    expect(mock.verifyWebhook({ rawBody, headers: new Headers() })).toBe(false)
    const headers = new Headers({ 'x-hub-signature-256': signMockPayload(rawBody, env) })
    expect(mock.verifyWebhook({ rawBody: rawBody.replace('PRICE', 'FREE'), headers })).toBe(false)
  })
})

describe('CapabilityError', () => {
  it('names the platform and the missing ability', () => {
    expect(new CapabilityError('youtube', 'private_reply')).toMatchObject({ code: 'capability_unavailable', httpStatus: 422 })
  })
})
