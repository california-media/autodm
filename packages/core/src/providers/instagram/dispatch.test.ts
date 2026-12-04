import { describe, expect, it } from 'vitest'
import { loadEnv } from '../../env.ts'
import { NotFoundError, ProviderError } from '../../errors.ts'
import { getProvider, providerCatalog } from '../registry.ts'
import { hubSignature } from '../signature.ts'
import { createInstagram } from './dispatch.ts'

const base = {
  APP_ORIGIN: 'https://app.example.test',
  API_ORIGIN: 'https://api.example.test',
  MONGODB_URI: 'mongodb://x',
  BETTER_AUTH_SECRET: 's'.repeat(32),
  TOKEN_ENCRYPTION_KEYS: `k1:${Buffer.alloc(32, 1).toString('base64')}`,
  META_WEBHOOK_VERIFY_TOKEN: 'verify',
}
const unified = { META_APP_ID: 'app-1', META_APP_SECRET: 'meta-secret', META_LOGIN_CONFIG_ID: 'cfg-1' }
const instagram = { INSTAGRAM_APP_ID: 'ig-app-1', INSTAGRAM_APP_SECRET: 'ig-secret' }
const both = loadEnv({ ...base, ...unified, ...instagram })

/** Records which address each call went to; answers every send with a message id. */
function recording() {
  const urls: string[] = []
  const fetchImpl = (async (input: string | URL | Request) => {
    urls.push(String(input))
    return new Response(JSON.stringify({ message_id: 'm1', access_token: 'IGAA-new', expires_in: 100 }), { status: 200 })
  }) as typeof fetch
  return { urls, fetchImpl }
}

describe('one Instagram, two logins (accounts connected either way keep working)', () => {
  it('sends with Unified Login for Facebook keys (EAA…) and with Instagram Login for Instagram keys (IG…)', async () => {
    const { urls, fetchImpl } = recording()
    const ig = createInstagram(both, fetchImpl)
    await ig.sendDirectMessage({ providerAccountId: '178', accessToken: 'EAAB-system-user' }, 'u1', { text: 'Hi' })
    await ig.sendDirectMessage({ providerAccountId: '178', accessToken: 'IGAA-long' }, 'u1', { text: 'Hi' })
    expect(new URL(urls[0] ?? '').host).toBe('graph.facebook.com')
    expect(new URL(urls[1] ?? '').host).toBe('graph.instagram.com')
  })

  it('connects new accounts with the login the setting chooses, unless the connection asks for the other', () => {
    const opts = { state: 'S', redirectUri: 'https://api.example.test/cb' }
    const host = (url: string) => new URL(url).host
    expect(host(createInstagram(both).authorizationUrl(opts))).toBe('www.facebook.com')
    expect(host(createInstagram(both).authorizationUrl({ ...opts, via: 'instagram' }))).toBe('www.instagram.com')
    const switched = loadEnv({ ...base, ...unified, ...instagram, INSTAGRAM_LOGIN: 'instagram' })
    expect(host(createInstagram(switched).authorizationUrl(opts))).toBe('www.instagram.com')
    expect(host(createInstagram(switched).authorizationUrl({ ...opts, via: 'unified' }))).toBe('www.facebook.com')
  })

  it('renews each key with the login that issued it', async () => {
    const { urls, fetchImpl } = recording()
    const ig = createInstagram(both, fetchImpl)
    expect((await ig.refreshAccessToken('IGAA-old')).accessToken).toBe('IGAA-new')
    expect(urls[0]).toContain('graph.instagram.com/refresh_access_token')
    // Unified keys never expire and can't be renewed: unchanged behaviour.
    await expect(ig.refreshAccessToken('EAAB-system-user')).rejects.toMatchObject({ providerCode: 'token_not_renewable' })
  })

  it('accepts notifications from either login', () => {
    const rawBody = '{"object":"instagram","entry":[]}'
    const signed = (key: string) => ({ rawBody, headers: new Headers({ 'x-hub-signature-256': hubSignature(key, rawBody) }) })
    expect(createInstagram(both).verifyWebhook(signed('meta-secret'))).toBe(true)
    expect(createInstagram(both).verifyWebhook(signed('ig-secret'))).toBe(true)
    expect(createInstagram(both).verifyWebhook(signed('someone-else'))).toBe(false)
  })

  it('says clearly when a login is not set up, instead of calling the wrong one', async () => {
    const unifiedOnly = createInstagram(loadEnv({ ...base, ...unified }))
    expect(() => unifiedOnly.authorizationUrl({ state: 'S', redirectUri: 'r', via: 'instagram' })).toThrow(NotFoundError)
    await expect(unifiedOnly.sendDirectMessage({ providerAccountId: '178', accessToken: 'IGAA-long' }, 'u', { text: 'x' })).rejects.toBeInstanceOf(
      ProviderError,
    )
    const instagramOnly = createInstagram(loadEnv({ ...base, ...instagram, INSTAGRAM_LOGIN: 'instagram' }))
    expect(new URL(instagramOnly.authorizationUrl({ state: 'S', redirectUri: 'r' })).host).toBe('www.instagram.com')
  })

  it("treats a login that isn't set up any more as a settings problem, not a dead key (restoring the setting fixes it)", async () => {
    const notSetUp = { providerCode: 'login_not_configured', retryable: true }
    const unifiedOnly = createInstagram(loadEnv({ ...base, ...unified }))
    await expect(unifiedOnly.sendDirectMessage({ providerAccountId: '178', accessToken: 'IGAA-long' }, 'u', { text: 'x' })).rejects.toMatchObject(notSetUp)
    await expect(unifiedOnly.refreshAccessToken('IGAA-long')).rejects.toMatchObject(notSetUp)
    const instagramOnly = createInstagram(loadEnv({ ...base, ...instagram, INSTAGRAM_LOGIN: 'instagram' }))
    await expect(instagramOnly.sendDirectMessage({ providerAccountId: '178', accessToken: 'EAAB-system-user' }, 'u', { text: 'x' })).rejects.toMatchObject(
      notSetUp,
    )
  })
})

describe('Instagram in the catalog', () => {
  it('is offered when either login is set up', () => {
    const avail = (env: ReturnType<typeof loadEnv>) => providerCatalog(env).providers.find((p) => p.id === 'instagram')?.available
    expect(avail(both)).toBe(true)
    expect(avail(loadEnv({ ...base, ...unified }))).toBe(true)
    expect(avail(loadEnv({ ...base, ...instagram, INSTAGRAM_LOGIN: 'instagram' }))).toBe(true)
    expect(avail(loadEnv(base))).toBe(false)
    expect(getProvider(both, 'instagram').id).toBe('instagram')
  })
})

describe('two ways to connect Instagram', () => {
  it('lists both logins when both are set up, the default first, and none when only one is', () => {
    const logins = (env: ReturnType<typeof loadEnv>) => providerCatalog(env).providers.find((p) => p.id === 'instagram')?.logins
    expect(logins(both)).toEqual(['unified', 'instagram'])
    expect(logins(loadEnv({ ...base, ...unified, ...instagram, INSTAGRAM_LOGIN: 'instagram' }))).toEqual(['instagram', 'unified'])
    // Today's live setup: one login, one Connect button, unchanged.
    expect(logins(loadEnv({ ...base, ...unified }))).toBeUndefined()
  })
})

