import type { Db } from 'mongodb'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createDataAccess } from '../data/access.ts'
import type { DataAccess } from '../data/access.ts'
import { closeMongo, ObjectId } from '../db/index.ts'
import { loadEnv } from '../env.ts'
import { ProviderError } from '../errors.ts'
import { createLogger } from '../log.ts'
import { createInstagram } from '../providers/instagram/dispatch.ts'
import { createMockProvider } from '../providers/mock.ts'
import type { SocialProvider } from '../providers/types.ts'
import { decryptSecret, encryptSecret, parseKeyring } from '../security/crypto.ts'
import { getTestDb } from '../testing/mongo.ts'
import { refreshExpiringTokens } from './refresh.ts'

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
const DAY = 86_400_000
const now = new Date('2026-12-01T00:00:00Z')
let db: Db
let data: DataAccess

async function seed(username: string, expiresInDays: number, status = 'active', token = `old-${username}`) {
  const orgId = new ObjectId()
  const id = await data.forOrg(orgId).collection('social_accounts').insertOne({
    provider: 'mock',
    providerAccountId: `mock:${username}`,
    username,
    displayName: username,
    avatarUrl: null,
    status,
    scopes: [],
    token: encryptSecret(token, keyring),
    tokenExpiresAt: new Date(now.getTime() + expiresInDays * DAY),
    connectedAt: now,
    connectedBy: 'u',
    updatedAt: now,
  } as never)
  return { orgId, id }
}

const failing = (err: Error): SocialProvider => ({ ...createMockProvider(env), refreshAccessToken: async () => Promise.reject(err) })

beforeAll(async () => {
  db = await getTestDb()
  data = await createDataAccess(async () => db)
})
afterAll(closeMongo)

describe('refreshExpiringTokens', () => {
  it('renews keys that expire within 10 days and leaves the rest alone', async () => {
    const soon = await seed('soon', 5)
    const later = await seed('later', 30)
    const result = await refreshExpiringTokens({ data, keyring, env, logger }, now)
    expect(result).toMatchObject({ refreshed: 1, expired: 0 })
    const fresh = await db.collection('social_accounts').findOne({ _id: soon.id })
    expect(decryptSecret(fresh?.token, keyring)).not.toBe('old-soon')
    expect(fresh?.tokenExpiresAt.getTime()).toBeGreaterThan(now.getTime() + 30 * DAY)
    expect(decryptSecret((await db.collection('social_accounts').findOne({ _id: later.id }))?.token, keyring)).toBe('old-later')
  })

  it('marks the account "needs reconnecting" when the platform refuses', async () => {
    const dead = await seed('dead', 2)
    const result = await refreshExpiringTokens(
      { data, keyring, env, logger, providerFor: () => failing(new ProviderError('expired', 'token_invalid', false)) },
      now,
    )
    expect(result.expired).toBeGreaterThanOrEqual(1)
    const doc = await db.collection('social_accounts').findOne({ _id: dead.id })
    expect(doc).toMatchObject({ status: 'expired', lastError: 'token_invalid' })
  })

  it('never marks accounts expired because of a settings or key mistake on our side (final review #5)', async () => {
    const victim = await seed('victim', 2)
    await refreshExpiringTokens({ data, keyring, env, logger, providerFor: () => failing(new Error('Unknown encryption key')) }, now)
    expect((await db.collection('social_accounts').findOne({ _id: victim.id }))?.status).toBe('active')
  })

  it('tries again tomorrow when the platform is only temporarily unavailable', async () => {
    const flaky = await seed('flaky', 2)
    await refreshExpiringTokens(
      { data, keyring, env, logger, providerFor: () => failing(new ProviderError('busy', 'graph_2', true)) },
      now,
    )
    expect((await db.collection('social_accounts').findOne({ _id: flaky.id }))?.status).toBe('active')
  })

  it('only a dead key means reconnecting: any other refusal leaves the account as it is and tries again tomorrow', async () => {
    const odd = await seed('odd', 2)
    const result = await refreshExpiringTokens(
      { data, keyring, env, logger, providerFor: () => failing(new ProviderError('Unsupported request - method type: get', 'graph_100', false)) },
      now,
    )
    expect(result.expired).toBe(0)
    expect(await db.collection('social_accounts').findOne({ _id: odd.id })).toMatchObject({ status: 'active' })
    expect((await db.collection('social_accounts').findOne({ _id: odd.id }))?.lastError).toBeUndefined()
  })

  it("keeps an Instagram Login account when that login isn't set up any more (restoring the setting fixes it)", async () => {
    const stranded = await seed('stranded', 2, 'active', 'IGAA-stranded')
    const unifiedOnly = createInstagram(
      loadEnv({
        APP_ORIGIN: 'https://app.example.test',
        API_ORIGIN: 'https://api.example.test',
        MONGODB_URI: 'mongodb://x',
        BETTER_AUTH_SECRET: 's'.repeat(32),
        TOKEN_ENCRYPTION_KEYS: `k1:${Buffer.alloc(32, 1).toString('base64')}`,
        META_APP_ID: 'app-1',
        META_APP_SECRET: 'meta-secret',
        META_LOGIN_CONFIG_ID: 'cfg-1',
        META_WEBHOOK_VERIFY_TOKEN: 'verify',
      }),
      (async () => new Response('{}', { status: 500 })) as typeof fetch,
    )
    await refreshExpiringTokens({ data, keyring, env, logger, providerFor: () => unifiedOnly }, now)
    expect(await db.collection('social_accounts').findOne({ _id: stranded.id })).toMatchObject({ status: 'active' })
  })
})
