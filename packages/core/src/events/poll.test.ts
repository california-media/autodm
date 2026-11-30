import type { Db } from 'mongodb'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDataAccess } from '../data/access.ts'
import type { DataAccess } from '../data/access.ts'
import { closeMongo, ensureIndexes, ObjectId } from '../db/index.ts'
import { loadEnv } from '../env.ts'
import { createLogger } from '../log.ts'
import { createMockProvider } from '../providers/mock.ts'
import type { NormalizedEvent } from '../providers/events.ts'
import type { SocialProvider } from '../providers/types.ts'
import type { QueueJob } from '../queue/types.ts'
import { encryptSecret, parseKeyring } from '../security/crypto.ts'
import { getTestDb } from '../testing/mongo.ts'
import { pollComments } from './poll.ts'

const env = loadEnv({
  APP_ORIGIN: 'https://app.example.test',
  API_ORIGIN: 'https://api.example.test',
  MONGODB_URI: 'mongodb://x',
  BETTER_AUTH_SECRET: 's'.repeat(32),
  TOKEN_ENCRYPTION_KEYS: `k1:${Buffer.alloc(32, 1).toString('base64')}`,
})
const keyring = parseKeyring(env.TOKEN_ENCRYPTION_KEYS)
const logger = createLogger({ level: 'fatal' })
const NOW = new Date('2026-11-30T08:00:00Z')
let db: Db
let data: DataAccess
let jobs: QueueJob[]
const queue = { enqueue: async (job: QueueJob) => void jobs.push(job), enqueueBatch: async () => {} }

const comment = (id: string, accountProviderId: string): NormalizedEvent => ({
  provider: 'instagram',
  accountProviderId,
  kind: 'comment',
  actor: { providerUserId: 'u1', username: 'fan' },
  objectId: id,
  postId: 'm1',
  text: 'PRICE',
  occurredAt: new Date('2026-11-30T07:59:00Z'),
  isEcho: false,
})

async function seed(opts: { automation: boolean; connectedAt?: Date }) {
  const orgId = new ObjectId()
  const scope = data.forOrg(orgId)
  const providerAccountId = `IG-${orgId.toHexString()}`
  const accountId = await scope.collection('social_accounts').insertOne({
    provider: 'instagram', providerAccountId, username: 'shop', displayName: 'Shop', avatarUrl: null, status: 'active',
    scopes: [], token: encryptSecret('BISU', keyring), tokenExpiresAt: null, connectedAt: opts.connectedAt ?? new Date('2026-11-30T07:00:00Z'), connectedBy: 'u', updatedAt: NOW,
  } as never)
  if (opts.automation) {
    await scope.collection('automations').insertOne({ status: 'active', trigger: { accountId, postScope: 'all', keywords: {} } } as never)
  }
  return { orgId, accountId, providerAccountId }
}

beforeAll(async () => {
  db = await getTestDb()
  await ensureIndexes(db)
  data = await createDataAccess(async () => db)
})
beforeEach(() => {
  jobs = []
})
afterAll(closeMongo)

describe('comment check (polling fallback for missing webhooks)', () => {
  it('stores new comments once, queues them like webhooks, and remembers when it last looked', async () => {
    const a = await seed({ automation: true })
    const listRecentComments = vi.fn(async () => [comment(`c-${a.orgId.toHexString()}`, a.providerAccountId)])
    const provider = { ...createMockProvider({ ...env, APP_ORIGIN: env.APP_ORIGIN }), listRecentComments } as SocialProvider
    const deps = { data, env, keyring, logger, queue, providerFor: () => provider }

    await pollComments(deps, NOW)
    expect(await db.collection('webhook_events').countDocuments({ accountProviderId: a.providerAccountId })).toBe(1)
    expect(jobs.filter((j) => j.type === 'event.process')).toHaveLength(1)
    expect((await db.collection('social_accounts').findOne({ _id: a.accountId }))?.lastCommentPollAt).toEqual(NOW)
    // It looks back no further than the connection time.
    const firstCall = listRecentComments.mock.calls[0] as unknown as [unknown, { since: Date }]
    expect(firstCall[1].since).toEqual(new Date('2026-11-30T07:00:00Z'))

    await pollComments(deps, new Date(NOW.getTime() + 30_000))
    expect(await db.collection('webhook_events').countDocuments({ accountProviderId: a.providerAccountId })).toBe(1)
    expect(jobs.filter((j) => j.type === 'event.process')).toHaveLength(1)
    // Next time it starts a little before the last look, so nothing slips between checks.
    const secondCall = listRecentComments.mock.calls[1] as unknown as [unknown, { since: Date }]
    expect(secondCall[1].since.getTime()).toBe(NOW.getTime() - 120_000)
  })

  it('leaves accounts with no automation switched on alone', async () => {
    const quiet = await seed({ automation: false })
    const listRecentComments = vi.fn(async () => [])
    const provider = { ...createMockProvider(env), listRecentComments } as SocialProvider
    await pollComments({ data, env, keyring, logger, queue, providerFor: () => provider }, NOW)
    expect(listRecentComments).not.toHaveBeenCalledWith(expect.objectContaining({ providerAccountId: quiet.providerAccountId }), expect.anything())
  })
})
