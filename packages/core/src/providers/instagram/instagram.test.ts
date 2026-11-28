import { describe, expect, it } from 'vitest'
import { loadEnv } from '../../env.ts'
import { ProviderError, ValidationError } from '../../errors.ts'
import { getProvider, providerCatalog } from '../registry.ts'
import { hubSignature } from '../signature.ts'
import { createInstagramProvider } from './instagram.ts'

const env = loadEnv({
  APP_ORIGIN: 'https://app.example.test',
  API_ORIGIN: 'https://api.example.test',
  MONGODB_URI: 'mongodb://x',
  BETTER_AUTH_SECRET: 's'.repeat(32),
  TOKEN_ENCRYPTION_KEYS: `k1:${Buffer.alloc(32, 1).toString('base64')}`,
  META_APP_ID: 'app-1',
  META_APP_SECRET: 'meta-secret',
  META_WEBHOOK_VERIFY_TOKEN: 'verify',
})
const GRAPH = 'https://graph.instagram.com/v24.0'

interface Call {
  url: string
  method: string
  body: string | null
}

/** Fake fetch: answers by "METHOD url-without-query" prefix, records every call. */
function fakeFetch(routes: Record<string, { status?: number; body: unknown }>) {
  const calls: Call[] = []
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    calls.push({ url, method, body: typeof init?.body === 'string' ? init.body : init?.body ? String(init.body) : null })
    const key = Object.keys(routes).find((k) => `${method} ${url}`.startsWith(k))
    const route = key ? routes[key] : { status: 404, body: { error: { message: 'no route', code: 1 } } }
    return new Response(JSON.stringify(route?.body), { status: route?.status ?? 200, headers: { 'content-type': 'application/json' } })
  }) as typeof fetch
  return { calls, fetchImpl }
}

const ctx = { providerAccountId: '17841400000000001', accessToken: 'IGAA-long' }

describe('Instagram OAuth', () => {
  it('asks for exactly the scopes AutoDM needs', () => {
    const url = new URL(createInstagramProvider(env).authorizationUrl({ state: 'S', redirectUri: 'https://api.example.test/cb' }))
    expect(url.origin + url.pathname).toBe('https://www.instagram.com/oauth/authorize')
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: 'app-1',
      redirect_uri: 'https://api.example.test/cb',
      response_type: 'code',
      scope: 'instagram_business_basic,instagram_business_manage_comments,instagram_business_manage_messages',
      state: 'S',
    })
  })

  it('exchanges the code for a long-lived token and reads the professional profile', async () => {
    const { calls, fetchImpl } = fakeFetch({
      'POST https://api.instagram.com/oauth/access_token': { body: { access_token: 'short', user_id: 1784140, permissions: [] } },
      'GET https://graph.instagram.com/access_token': { body: { access_token: 'IGAA-long', token_type: 'bearer', expires_in: 5_184_000 } },
      [`GET ${GRAPH}/me`]: {
        body: { user_id: '17841400000000001', username: 'maya.bakes', name: 'Maya Bakes', profile_picture_url: 'https://cdn/p.jpg', account_type: 'BUSINESS' },
      },
    })
    const identity = await createInstagramProvider(env, fetchImpl).exchangeCode({ code: 'CODE', redirectUri: 'https://api.example.test/cb' })
    expect(identity).toMatchObject({
      providerAccountId: '17841400000000001',
      username: 'maya.bakes',
      displayName: 'Maya Bakes',
      avatarUrl: 'https://cdn/p.jpg',
      accessToken: 'IGAA-long',
    })
    expect(identity.tokenExpiresAt!.getTime()).toBeGreaterThan(Date.now() + 59 * 86_400_000)
    expect(new URLSearchParams(calls[0]?.body ?? '').get('grant_type')).toBe('authorization_code')
    expect(calls[1]?.url).toContain('grant_type=ig_exchange_token')
    expect(calls[1]?.url).toContain('client_secret=meta-secret')
  })

  it('accepts either token response shape, any account-type casing, and keeps both account ids (final review #4)', async () => {
    const { fetchImpl, calls } = fakeFetch({
      'POST https://api.instagram.com/oauth/access_token': {
        body: { data: [{ access_token: 'short', user_id: 1, permissions: 'instagram_business_basic,instagram_business_manage_messages' }] },
      },
      'GET https://graph.instagram.com/access_token': { body: { access_token: 'long', expires_in: 100 } },
      [`GET ${GRAPH}/me`]: { body: { id: '9001', user_id: '17841400000000001', username: 'maya.bakes', account_type: 'Media_Creator' } },
    })
    const identity = await createInstagramProvider(env, fetchImpl).exchangeCode({ code: 'C', redirectUri: 'r' })
    expect(identity).toMatchObject({ providerAccountId: '17841400000000001', providerScopedId: '9001' })
    expect(identity.scopes).toEqual(['instagram_business_basic', 'instagram_business_manage_messages'])
    expect(calls[2]?.url).toContain('fields=id%2Cuser_id%2Cusername')
  })

  it('refuses a profile without an account id', async () => {
    const { fetchImpl } = fakeFetch({
      'POST https://api.instagram.com/oauth/access_token': { body: { access_token: 'short' } },
      'GET https://graph.instagram.com/access_token': { body: { access_token: 'long' } },
      [`GET ${GRAPH}/me`]: { body: { username: 'x', account_type: 'BUSINESS' } },
    })
    await expect(createInstagramProvider(env, fetchImpl).exchangeCode({ code: 'C', redirectUri: 'r' })).rejects.toThrow()
  })

  it('refuses personal Instagram accounts (they have no API)', async () => {
    const { fetchImpl } = fakeFetch({
      'POST https://api.instagram.com/oauth/access_token': { body: { access_token: 'short', user_id: 1 } },
      'GET https://graph.instagram.com/access_token': { body: { access_token: 'long', expires_in: 100 } },
      [`GET ${GRAPH}/me`]: { body: { user_id: '1', username: 'me', account_type: 'PERSONAL' } },
    })
    await expect(createInstagramProvider(env, fetchImpl).exchangeCode({ code: 'C', redirectUri: 'r' })).rejects.toBeInstanceOf(ValidationError)
  })

  it('refreshes long-lived tokens', async () => {
    const { calls, fetchImpl } = fakeFetch({
      'GET https://graph.instagram.com/refresh_access_token': { body: { access_token: 'IGAA-new', expires_in: 5_184_000 } },
    })
    const fresh = await createInstagramProvider(env, fetchImpl).refreshAccessToken('IGAA-old')
    expect(fresh.accessToken).toBe('IGAA-new')
    expect(calls[0]?.url).toContain('grant_type=ig_refresh_token')
  })
})

describe('Instagram sends', () => {
  it('replies to a comment publicly', async () => {
    const { calls, fetchImpl } = fakeFetch({ [`POST ${GRAPH}/c_1/replies`]: { body: { id: 'r_1' } } })
    expect(await createInstagramProvider(env, fetchImpl).sendPublicCommentReply(ctx, 'c_1', 'Thanks!')).toEqual({ id: 'r_1' })
    expect(new URLSearchParams(calls[0]?.body ?? '').get('message')).toBe('Thanks!')
  })

  it('sends a private reply to the commenter, with quick replies', async () => {
    const { calls, fetchImpl } = fakeFetch({ [`POST ${GRAPH}/me/messages`]: { body: { recipient_id: 'u', message_id: 'm_1' } } })
    const res = await createInstagramProvider(env, fetchImpl).sendPrivateReply(ctx, 'c_1', {
      text: 'Here you go',
      quickReplies: [{ title: 'Send link', payload: 'LINK' }],
    })
    expect(res).toEqual({ id: 'm_1' })
    expect(JSON.parse(calls[0]?.body ?? '{}')).toEqual({
      recipient: { comment_id: 'c_1' },
      message: { text: 'Here you go', quick_replies: [{ content_type: 'text', title: 'Send link', payload: 'LINK' }] },
    })
  })

  it('sends a direct message to a person', async () => {
    const { calls, fetchImpl } = fakeFetch({ [`POST ${GRAPH}/me/messages`]: { body: { message_id: 'm_2' } } })
    await createInstagramProvider(env, fetchImpl).sendDirectMessage(ctx, 'u_9', { text: 'Hi' })
    expect(JSON.parse(calls[0]?.body ?? '{}')).toEqual({ recipient: { id: 'u_9' }, message: { text: 'Hi' } })
  })
})

describe('Instagram follow status', () => {
  it('reports what Instagram confirms and "unknown" otherwise', async () => {
    const yes = fakeFetch({ [`GET ${GRAPH}/u_1`]: { body: { is_user_follow_business: true } } })
    const no = fakeFetch({ [`GET ${GRAPH}/u_1`]: { body: { is_user_follow_business: false } } })
    const denied = fakeFetch({ [`GET ${GRAPH}/u_1`]: { status: 400, body: { error: { message: 'User consent is required', code: 230 } } } })
    expect(await createInstagramProvider(env, yes.fetchImpl).checkFollowStatus(ctx, 'u_1')).toBe('following')
    expect(await createInstagramProvider(env, no.fetchImpl).checkFollowStatus(ctx, 'u_1')).toBe('not_following')
    expect(await createInstagramProvider(env, denied.fetchImpl).checkFollowStatus(ctx, 'u_1')).toBe('unknown')
  })
})

describe('Instagram errors', () => {
  it('marks rate limits as retryable and expired access as token_invalid', async () => {
    const limited = fakeFetch({ [`POST ${GRAPH}/c/replies`]: { status: 429, body: { error: { message: 'slow down', code: 4 } } } })
    const expired = fakeFetch({ [`POST ${GRAPH}/c/replies`]: { status: 400, body: { error: { message: 'expired', code: 190 } } } })
    const e1 = await createInstagramProvider(env, limited.fetchImpl).sendPublicCommentReply(ctx, 'c', 'x').catch((e: unknown) => e)
    const e2 = await createInstagramProvider(env, expired.fetchImpl).sendPublicCommentReply(ctx, 'c', 'x').catch((e: unknown) => e)
    expect(e1).toBeInstanceOf(ProviderError)
    expect(e1).toMatchObject({ retryable: true })
    expect(e2).toMatchObject({ retryable: false, providerCode: 'token_invalid' })
  })
})

describe('Instagram posts and webhooks', () => {
  it('lists posts and Reels', async () => {
    const { fetchImpl } = fakeFetch({
      [`GET ${GRAPH}/me/media`]: {
        body: {
          data: [
            { id: 'm1', caption: 'Reel!', media_product_type: 'REELS', media_type: 'VIDEO', permalink: 'https://ig/p/1', thumbnail_url: 'https://cdn/t1.jpg', timestamp: '2026-11-27T10:00:00+0000' },
            { id: 'm2', media_product_type: 'FEED', media_type: 'IMAGE', media_url: 'https://cdn/i2.jpg', timestamp: '2026-11-26T10:00:00+0000' },
          ],
        },
      },
    })
    const posts = await createInstagramProvider(env, fetchImpl).getPosts(ctx)
    expect(posts.map((p) => [p.providerPostId, p.kind, p.thumbnailUrl])).toEqual([
      ['m1', 'reel', 'https://cdn/t1.jpg'],
      ['m2', 'post', 'https://cdn/i2.jpg'],
    ])
  })

  it('subscribes the account to comment and message events', async () => {
    const { calls, fetchImpl } = fakeFetch({ [`POST ${GRAPH}/me/subscribed_apps`]: { body: { success: true } } })
    await createInstagramProvider(env, fetchImpl).subscribeToWebhooks(ctx)
    expect(calls[0]?.url).toContain('subscribed_fields=comments%2Cmessages%2Cmessaging_postbacks')
  })

  it('verifies Meta signatures with the app secret', () => {
    const rawBody = '{"object":"instagram","entry":[]}'
    const ig = createInstagramProvider(env)
    expect(ig.verifyWebhook({ rawBody, headers: new Headers({ 'x-hub-signature-256': hubSignature('meta-secret', rawBody) }) })).toBe(true)
    expect(ig.verifyWebhook({ rawBody, headers: new Headers({ 'x-hub-signature-256': hubSignature('nope', rawBody) }) })).toBe(false)
  })

  it('normalizes comments, replies, messages, echoes and button taps; skips unknown fields', () => {
    const events = createInstagramProvider(env).normalizeWebhookEvent({
      object: 'instagram',
      entry: [
        {
          id: '17841400000000001',
          time: 1_764_000_000,
          changes: [
            { field: 'comments', value: { from: { id: 'u1', username: 'ana' }, media: { id: 'm1' }, id: 'c1', text: 'PRICE' } },
            { field: 'comments', value: { from: { id: '17841400000000001', username: 'maya.bakes' }, media: { id: 'm1' }, id: 'c2', parent_id: 'c1', text: 'Sent!' } },
            { field: 'mentions', value: { media_id: 'x' } },
          ],
          messaging: [
            { sender: { id: 'u1' }, recipient: { id: '17841400000000001' }, timestamp: 1_764_000_001_000, message: { mid: 'mid1', text: 'hi' } },
            { sender: { id: '17841400000000001' }, recipient: { id: 'u1' }, timestamp: 1_764_000_002_000, message: { mid: 'mid2', text: 'hello', is_echo: true } },
            { sender: { id: 'u1' }, recipient: { id: '17841400000000001' }, timestamp: 1_764_000_003_000, postback: { mid: 'mid3', title: 'Send link', payload: 'LINK' } },
          ],
        },
      ],
    })
    expect(events.map((e) => [e.kind, e.objectId, e.isEcho])).toEqual([
      ['comment', 'c1', false],
      ['comment', 'c2', false],
      ['dm', 'mid1', false],
      ['dm', 'mid2', true],
      ['postback', 'mid3', false],
    ])
    expect(events[1]?.parentId).toBe('c1')
    expect(events[4]?.payload).toBe('LINK')
  })
})

describe('Instagram quick reply taps', () => {
  it('keeps the payload of a tapped quick reply so the right run resumes', () => {
    const events = createInstagramProvider(env).normalizeWebhookEvent({
      object: 'instagram',
      entry: [
        {
          id: '17841400000000001',
          time: 1_764_000_000,
          messaging: [
            {
              sender: { id: 'u1' },
              recipient: { id: '17841400000000001' },
              timestamp: 1_764_000_004_000,
              message: { mid: 'mid4', text: 'Send it', quick_reply: { payload: 'autodm:0123456789abcdef01234567:wait_tap' } },
            },
          ],
        },
      ],
    })
    expect(events[0]).toMatchObject({ kind: 'dm', text: 'Send it', payload: 'autodm:0123456789abcdef01234567:wait_tap' })
  })
})

describe('Instagram availability', () => {
  it('is offered once the Meta app is configured', () => {
    expect(providerCatalog(env).providers.find((p) => p.id === 'instagram')).toMatchObject({ available: true, reason: null })
    expect(getProvider(env, 'instagram').id).toBe('instagram')
  })
})
