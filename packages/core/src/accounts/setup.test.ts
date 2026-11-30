import type { Db } from 'mongodb'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createDataAccess } from '../data/access.ts'
import type { DataAccess } from '../data/access.ts'
import { closeMongo, ObjectId } from '../db/index.ts'
import { loadEnv } from '../env.ts'
import { ProviderError } from '../errors.ts'
import { createLogger } from '../log.ts'
import { createMockProvider } from '../providers/mock.ts'
import type { SocialProvider } from '../providers/types.ts'
import { encryptSecret, parseKeyring } from '../security/crypto.ts'
import { getTestDb } from '../testing/mongo.ts'
import { resubscribeMissingWebhooks, setupConnectedAccount } from './setup.ts'

const env = loadEnv({
  APP_ORIGIN: 'https://app.example.test',
  API_ORIGIN: 'https://api.example.test',
  MONGODB_URI: 'mongodb://x',
  BETTER_AUTH_SECRET: 's'.repeat(32),
  TOKEN_ENCRYPTION_KEYS: `k1:${Buffer.alloc(32, 1).toString('base64')}`,
  ENABLE_MOCK_PROVIDER: 'true',
})
const keyring = parseKeyring(env.TOKEN_ENCRYPTION_KEYS)
const logger = createLogger({ level: 'fatal' })
let db: Db
let data: DataAccess

async function seed(name: string) {
  const orgId = new ObjectId()
  const id = await data.forOrg(orgId).collection('social_accounts').insertOne({
    provider: 'mock', providerAccountId: `mock:${name}`, username: name, displayName: name, avatarUrl: null, status: 'active',
    scopes: [], token: encryptSecret('t', keyring), tokenExpiresAt: null, connectedAt: new Date(), connectedBy: 'u', updatedAt: new Date(),
  } as never)
  return { orgId, id }
}
const withSubscribe = (impl: SocialProvider['subscribeToWebhooks']): SocialProvider => ({ ...createMockProvider(env), subscribeToWebhooks: impl })

beforeAll(async () => {
  db = await getTestDb()
  data = await createDataAccess(async () => db)
})
afterAll(closeMongo)

describe('account setup (final review #3)', () => {
  it('records that the account is receiving events', async () => {
    const a = await seed('ok')
    await setupConnectedAccount({ data, env, keyring, logger }, a.orgId, a.id)
    expect((await db.collection('social_accounts').findOne({ _id: a.id }))?.webhookSubscribed).toBe(true)
  })

  it('retries temporary failures through the queue instead of swallowing them', async () => {
    const a = await seed('busy')
    const deps = { data, env, keyring, logger, providerFor: () => withSubscribe(async () => Promise.reject(new ProviderError('busy', 'graph_2', true))) }
    await expect(setupConnectedAccount(deps, a.orgId, a.id)).rejects.toBeInstanceOf(ProviderError)
  })

  it('records a permanent failure so the owner can see it, and the daily job tries again', async () => {
    const a = await seed('denied')
    const deny = { data, env, keyring, logger, providerFor: () => withSubscribe(async () => Promise.reject(new ProviderError('no permission', 'graph_10', false))) }
    await setupConnectedAccount(deny, a.orgId, a.id)
    expect(await db.collection('social_accounts').findOne({ _id: a.id })).toMatchObject({ webhookSubscribed: false, lastError: 'graph_10' })
    const result = await resubscribeMissingWebhooks({ data, env, keyring, logger })
    expect(result.subscribed).toBeGreaterThanOrEqual(1)
    expect((await db.collection('social_accounts').findOne({ _id: a.id }))?.webhookSubscribed).toBe(true)
  })

  it('also signs up accounts whose sign-up never ran (go-live final review M4)', async () => {
    const a = await seed('never.ran')
    expect((await db.collection('social_accounts').findOne({ _id: a.id }))?.webhookSubscribed).toBeUndefined()
    await resubscribeMissingWebhooks({ data, env, keyring, logger })
    expect((await db.collection('social_accounts').findOne({ _id: a.id }))?.webhookSubscribed).toBe(true)
  })
})
