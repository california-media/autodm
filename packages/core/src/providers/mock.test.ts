import { describe, expect, it } from 'vitest'
import { loadEnv } from '../env.ts'
import { ValidationError } from '../errors.ts'
import { createMockProvider } from './mock.ts'
import { getProvider, providerCatalog } from './registry.ts'

const env = loadEnv({
  APP_ORIGIN: 'https://app.example.test',
  API_ORIGIN: 'https://api.example.test',
  MONGODB_URI: 'mongodb://x',
  BETTER_AUTH_SECRET: 's'.repeat(32),
  TOKEN_ENCRYPTION_KEYS: `k1:${Buffer.alloc(32, 1).toString('base64')}`,
  ENABLE_MOCK_PROVIDER: 'true',
})

describe('mock Instagram provider', () => {
  const mock = createMockProvider(env)

  it('sends people to the practice consent page in the app', () => {
    const url = new URL(mock.authorizationUrl({ state: 'S1', redirectUri: 'https://api.example.test/v1/oauth/mock/callback' }))
    expect(url.origin + url.pathname).toBe('https://app.example.test/oauth/mock')
    expect(url.searchParams.get('state')).toBe('S1')
    expect(url.searchParams.get('redirect_uri')).toBe('https://api.example.test/v1/oauth/mock/callback')
  })

  it('exchanges a practice code for an identity with a token', async () => {
    const [id] = await mock.exchangeCode({ code: 'mock_maya.bakes', redirectUri: 'x' })
    if (!id) throw new Error('no identity')
    expect(id).toMatchObject({ providerAccountId: 'mock:maya.bakes', username: 'maya.bakes' })
    expect(id.accessToken.length).toBeGreaterThan(20)
    expect(id.tokenExpiresAt?.getTime()).toBeGreaterThan(Date.now() + 59 * 86_400_000)
  })

  it("connects several practice accounts at once, like sharing several on Meta's screen (review I1)", async () => {
    const ids = await mock.exchangeCode({ code: 'mock_one.acct,two.acct', redirectUri: 'x' })
    expect(ids.map((i) => i.username)).toEqual(['one.acct', 'two.acct'])
  })

  it('rejects malformed codes', async () => {
    await expect(mock.exchangeCode({ code: 'mock_X', redirectUri: 'x' })).rejects.toBeInstanceOf(ValidationError)
    await expect(mock.exchangeCode({ code: 'evil', redirectUri: 'x' })).rejects.toBeInstanceOf(ValidationError)
  })

  it('offers the Instagram capability set', () => {
    expect(mock.capabilities()).toEqual(
      expect.arrayContaining(['private_reply', 'public_comment_reply', 'follow_status', 'dm_in_window']),
    )
  })
})

describe('provider catalog', () => {
  it('lists real platforms as not available yet, with a reason', () => {
    const catalog = providerCatalog(env)
    const instagram = catalog.providers.find((p) => p.id === 'instagram')
    expect(instagram).toMatchObject({ available: false })
    expect(instagram?.reason).toBeTruthy()
    expect(catalog.providers.find((p) => p.id === 'mock')).toMatchObject({ available: true })
  })

  it('hides the practice account when it is disabled', () => {
    const off = { ...env, ENABLE_MOCK_PROVIDER: false }
    expect(providerCatalog(off).providers.some((p) => p.id === 'mock')).toBe(false)
    expect(() => getProvider(off, 'mock')).toThrow()
    expect(() => getProvider(env, 'instagram')).toThrow()
    expect(getProvider(env, 'mock').id).toBe('mock')
  })
})
