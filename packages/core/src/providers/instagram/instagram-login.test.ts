import { describe, expect, it } from 'vitest'
import { loadEnv } from '../../env.ts'
import { ProviderError, ValidationError } from '../../errors.ts'
import { hubSignature } from '../signature.ts'
import { createInstagramLoginProvider } from './instagram-login.ts'

const env = loadEnv({
  APP_ORIGIN: 'https://app.example.test',
  API_ORIGIN: 'https://api.example.test',
  MONGODB_URI: 'mongodb://x',
  BETTER_AUTH_SECRET: 's'.repeat(32),
  TOKEN_ENCRYPTION_KEYS: `k1:${Buffer.alloc(32, 1).toString('base64')}`,
  INSTAGRAM_APP_ID: 'ig-app-1',
  INSTAGRAM_APP_SECRET: 'ig-secret',
  META_APP_ID: 'app-1',
  META_APP_SECRET: 'meta-secret',
  META_WEBHOOK_VERIFY_TOKEN: 'verify',
  META_LOGIN_CONFIG_ID: 'cfg-1',
})
const GRAPH = 'https://graph.instagram.com/v27.0'
const IG = '17841400000000001'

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

const ctx = { providerAccountId: IG, accessToken: 'IGAA-long' }
const provider = (fetchImpl?: typeof fetch) => createInstagramLoginProvider(env, fetchImpl)

describe('Instagram Login: connecting (no Facebook Page needed)', () => {
  it("opens Instagram's own login with exactly the permissions AutoDM needs", () => {
    const url = new URL(provider().authorizationUrl({ state: 'S', redirectUri: 'https://api.example.test/cb' }))
    expect(url.origin + url.pathname).toBe('https://www.instagram.com/oauth/authorize')
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: 'ig-app-1',
      redirect_uri: 'https://api.example.test/cb',
      response_type: 'code',
      scope: 'instagram_business_basic,instagram_business_manage_comments,instagram_business_manage_messages',
      state: 'S',
    })
  })

  it('exchanges the code for a 60-day key and reads the professional profile', async () => {
    const { calls, fetchImpl } = fakeFetch({
      'POST https://api.instagram.com/oauth/access_token': { body: { access_token: 'short', user_id: 1784140, permissions: [] } },
      'GET https://graph.instagram.com/access_token': { body: { access_token: 'IGAA-long', token_type: 'bearer', expires_in: 5_184_000 } },
      [`GET ${GRAPH}/me`]: { body: { id: '9001', user_id: IG, username: 'maya.bakes', name: 'Maya Bakes', profile_picture_url: 'https://cdn/p.jpg', account_type: 'BUSINESS' } },
    })
    const identities = await provider(fetchImpl).exchangeCode({ code: 'CODE', redirectUri: 'https://api.example.test/cb' })
    expect(identities).toHaveLength(1)
    // The id webhooks use: the same professional-account id Unified Login used, so a reconnect updates the account.
    expect(identities[0]).toMatchObject({
      providerAccountId: IG,
      providerScopedId: '9001',
      username: 'maya.bakes',
      displayName: 'Maya Bakes',
      avatarUrl: 'https://cdn/p.jpg',
      accessToken: 'IGAA-long',
      scopes: ['instagram_business_basic', 'instagram_business_manage_comments', 'instagram_business_manage_messages'],
    })
    expect(identities[0]?.tokenExpiresAt?.getTime()).toBeGreaterThan(Date.now() + 59 * 86_400_000)
    expect(Object.fromEntries(new URLSearchParams(calls[0]?.body ?? ''))).toMatchObject({
      client_id: 'ig-app-1',
      client_secret: 'ig-secret',
      grant_type: 'authorization_code',
      code: 'CODE',
    })
    expect(calls[1]?.url).toContain('grant_type=ig_exchange_token')
    expect(calls[1]?.url).toContain('client_secret=ig-secret')
  })

  it('tries the versioned address when Instagram refuses the 60-day exchange (live test 2026-11-30: "Unsupported request")', async () => {
    const { calls, fetchImpl } = fakeFetch({
      'POST https://api.instagram.com/oauth/access_token': { body: { access_token: 'short', permissions: 'instagram_business_basic' } },
      'GET https://graph.instagram.com/access_token': {
        status: 400,
        body: { error: { message: 'Unsupported request - method type: get', code: 100 } },
      },
      [`GET ${GRAPH}/access_token`]: { body: { access_token: 'IGAA-long', expires_in: 5_184_000 } },
      [`GET ${GRAPH}/me`]: { body: { user_id: IG, username: 'maya.bakes', account_type: 'MEDIA_CREATOR' } },
    })
    const [identity] = await provider(fetchImpl).exchangeCode({ code: 'C', redirectUri: 'r' })
    expect(identity?.accessToken).toBe('IGAA-long')
    expect(calls.map((c) => c.url.split('?')[0])).toContain(`${GRAPH}/access_token`)
  })

  it('accepts the wrapped token answer and any account-type casing', async () => {
    const { fetchImpl } = fakeFetch({
      'POST https://api.instagram.com/oauth/access_token': {
        body: { data: [{ access_token: 'short', user_id: 1, permissions: 'instagram_business_basic,instagram_business_manage_messages' }] },
      },
      'GET https://graph.instagram.com/access_token': { body: { access_token: 'long', expires_in: 100 } },
      [`GET ${GRAPH}/me`]: { body: { user_id: IG, username: 'maya.bakes', account_type: 'Media_Creator' } },
    })
    const [identity] = await provider(fetchImpl).exchangeCode({ code: 'C', redirectUri: 'r' })
    expect(identity?.scopes).toEqual(['instagram_business_basic', 'instagram_business_manage_messages'])
  })

  it('refuses personal Instagram accounts, and a profile without an account id', async () => {
    const personal = fakeFetch({
      'POST https://api.instagram.com/oauth/access_token': { body: { access_token: 'short' } },
      'GET https://graph.instagram.com/access_token': { body: { access_token: 'long' } },
      [`GET ${GRAPH}/me`]: { body: { user_id: '1', username: 'me', account_type: 'PERSONAL' } },
    })
    const noId = fakeFetch({
      'POST https://api.instagram.com/oauth/access_token': { body: { access_token: 'short' } },
      'GET https://graph.instagram.com/access_token': { body: { access_token: 'long' } },
      [`GET ${GRAPH}/me`]: { body: { username: 'x', account_type: 'BUSINESS' } },
    })
    await expect(provider(personal.fetchImpl).exchangeCode({ code: 'C', redirectUri: 'r' })).rejects.toBeInstanceOf(ValidationError)
    await expect(provider(noId.fetchImpl).exchangeCode({ code: 'C', redirectUri: 'r' })).rejects.toBeInstanceOf(ValidationError)
  })

  it('refuses an account id sent as a number too large to keep exactly, and accepts a small numeric one', async () => {
    const withId = (userId: unknown) =>
      fakeFetch({
        'POST https://api.instagram.com/oauth/access_token': { body: { access_token: 'short' } },
        'GET https://graph.instagram.com/access_token': { body: { access_token: 'long' } },
        [`GET ${GRAPH}/me`]: { body: { user_id: userId, username: 'maya.bakes', account_type: 'BUSINESS' } },
      }).fetchImpl
    // A 17-digit id in JSON is read as an inexact number: connecting it would store the wrong account.
    const err = await provider(withId(2 ** 53 + 2)).exchangeCode({ code: 'C', redirectUri: 'r' }).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ValidationError)
    expect(err).toMatchObject({ details: { reason: 'instagram_account_id' } })
    const [identity] = await provider(withId(1784140)).exchangeCode({ code: 'C', redirectUri: 'r' })
    expect(identity?.providerAccountId).toBe('1784140')
  })

  it('says the account was connected with Instagram Login', async () => {
    const { fetchImpl } = fakeFetch({
      'POST https://api.instagram.com/oauth/access_token': { body: { access_token: 'short' } },
      'GET https://graph.instagram.com/access_token': { body: { access_token: 'IGAA-long' } },
      [`GET ${GRAPH}/me`]: { body: { user_id: IG, username: 'maya.bakes', account_type: 'BUSINESS' } },
    })
    const [identity] = await provider(fetchImpl).exchangeCode({ code: 'C', redirectUri: 'r' })
    expect(identity?.login).toBe('instagram')
  })

  it('renews the 60-day key', async () => {
    const { calls, fetchImpl } = fakeFetch({ 'GET https://graph.instagram.com/refresh_access_token': { body: { access_token: 'IGAA-new', expires_in: 5_184_000 } } })
    const fresh = await provider(fetchImpl).refreshAccessToken('IGAA-old')
    expect(fresh.accessToken).toBe('IGAA-new')
    expect(fresh.tokenExpiresAt?.getTime()).toBeGreaterThan(Date.now() + 59 * 86_400_000)
    expect(calls[0]?.url).toContain('grant_type=ig_refresh_token')
  })

  it('tries the versioned address when Instagram refuses the renewal, as for the 60-day exchange', async () => {
    const { calls, fetchImpl } = fakeFetch({
      'GET https://graph.instagram.com/refresh_access_token': {
        status: 400,
        body: { error: { message: 'Unsupported request - method type: get', code: 100 } },
      },
      [`GET ${GRAPH}/refresh_access_token`]: { body: { access_token: 'IGAA-new', expires_in: 5_184_000 } },
    })
    const fresh = await provider(fetchImpl).refreshAccessToken('IGAA-old')
    expect(fresh.accessToken).toBe('IGAA-new')
    expect(calls.map((c) => c.url.split('?')[0])).toEqual(['https://graph.instagram.com/refresh_access_token', `${GRAPH}/refresh_access_token`])
    expect(calls[1]?.url).toContain('grant_type=ig_refresh_token')
  })

  it('does not try the other address when Instagram is only busy (the renewal is retried tomorrow)', async () => {
    const { calls, fetchImpl } = fakeFetch({
      'GET https://graph.instagram.com/refresh_access_token': { status: 503, body: { error: { message: 'busy', code: 2 } } },
    })
    await expect(provider(fetchImpl).refreshAccessToken('IGAA-old')).rejects.toMatchObject({ retryable: true })
    expect(calls).toHaveLength(1)
  })

  it('subscribes the account to comments, messages and button taps, and unsubscribes on disconnect', async () => {
    const { calls, fetchImpl } = fakeFetch({
      [`POST ${GRAPH}/me/subscribed_apps`]: { body: { success: true } },
      [`DELETE ${GRAPH}/me/subscribed_apps`]: { body: { success: true } },
    })
    await provider(fetchImpl).subscribeToWebhooks(ctx)
    await provider(fetchImpl).revoke(ctx)
    expect(calls[0]?.url).toContain('subscribed_fields=comments%2Cmessages%2Cmessaging_postbacks')
    expect(calls[1]).toMatchObject({ method: 'DELETE' })
  })
})

describe('Instagram Login: sending', () => {
  it('replies to a comment publicly', async () => {
    const { calls, fetchImpl } = fakeFetch({ [`POST ${GRAPH}/c_1/replies`]: { body: { id: 'r_1' } } })
    expect(await provider(fetchImpl).sendPublicCommentReply(ctx, 'c_1', 'Thanks!')).toEqual({ id: 'r_1' })
    expect(new URLSearchParams(calls[0]?.body ?? '').get('message')).toBe('Thanks!')
  })

  it('sends the two-button card as a private reply', async () => {
    const { calls, fetchImpl } = fakeFetch({ [`POST ${GRAPH}/me/messages`]: { body: { recipient_id: 'u', message_id: 'm_1' } } })
    const res = await provider(fetchImpl).sendPrivateReply(ctx, 'c_1', {
      text: "Tap the button and I'll send it over 👇",
      buttons: [
        { type: 'url', title: 'Visit profile', url: 'https://www.instagram.com/maya.bakes/' },
        { type: 'postback', title: "I'm following ✅", payload: 'autodm:run:wait' },
      ],
    })
    expect(res).toEqual({ id: 'm_1' })
    expect(JSON.parse(calls[0]?.body ?? '{}')).toEqual({
      recipient: { comment_id: 'c_1' },
      message: {
        attachment: {
          type: 'template',
          payload: {
            template_type: 'button',
            text: "Tap the button and I'll send it over 👇",
            buttons: [
              { type: 'web_url', url: 'https://www.instagram.com/maya.bakes/', title: 'Visit profile' },
              { type: 'postback', title: "I'm following ✅", payload: 'autodm:run:wait' },
            ],
          },
        },
      },
    })
  })

  it('falls back to text plus a quick reply when Instagram refuses the card', async () => {
    let n = 0
    const calls: string[] = []
    const fetchImpl = (async (_input: string | URL | Request, init?: RequestInit) => {
      calls.push(String(init?.body))
      n++
      return n === 1
        ? new Response(JSON.stringify({ error: { message: 'Invalid parameter', code: 100 } }), { status: 400 })
        : new Response(JSON.stringify({ message_id: 'm_2' }), { status: 200 })
    }) as typeof fetch
    const res = await provider(fetchImpl).sendPrivateReply(ctx, 'c_1', {
      text: 'Tap below',
      buttons: [
        { type: 'url', title: 'Visit profile', url: 'https://www.instagram.com/maya.bakes/' },
        { type: 'postback', title: "I'm following ✅", payload: 'P' },
      ],
    })
    expect(res).toEqual({ id: 'm_2' })
    expect(JSON.parse(calls[1] ?? '{}').message).toEqual({
      text: 'Tap below\n\nVisit profile: https://www.instagram.com/maya.bakes/',
      quick_replies: [{ content_type: 'text', title: "I'm following ✅", payload: 'P' }],
    })
  })

  it('sends a direct message to a person', async () => {
    const { calls, fetchImpl } = fakeFetch({ [`POST ${GRAPH}/me/messages`]: { body: { message_id: 'm_3' } } })
    await provider(fetchImpl).sendDirectMessage(ctx, 'u_9', { text: 'Hi' })
    expect(JSON.parse(calls[0]?.body ?? '{}')).toEqual({ recipient: { id: 'u_9' }, message: { text: 'Hi' } })
  })

  it('marks rate limits as retryable and expired access as token_invalid', async () => {
    const limited = fakeFetch({ [`POST ${GRAPH}/c/replies`]: { status: 429, body: { error: { message: 'slow down', code: 4 } } } })
    const expired = fakeFetch({ [`POST ${GRAPH}/c/replies`]: { status: 400, body: { error: { message: 'expired', code: 190 } } } })
    const e1 = await provider(limited.fetchImpl).sendPublicCommentReply(ctx, 'c', 'x').catch((e: unknown) => e)
    const e2 = await provider(expired.fetchImpl).sendPublicCommentReply(ctx, 'c', 'x').catch((e: unknown) => e)
    expect(e1).toBeInstanceOf(ProviderError)
    expect(e1).toMatchObject({ retryable: true })
    expect(e2).toMatchObject({ retryable: false, providerCode: 'token_invalid' })
  })
})

describe('Instagram Login: follow status, posts, comments', () => {
  it('reports what Instagram confirms and "unknown" otherwise', async () => {
    const yes = fakeFetch({ [`GET ${GRAPH}/u_1`]: { body: { is_user_follow_business: true } } })
    const no = fakeFetch({ [`GET ${GRAPH}/u_1`]: { body: { is_user_follow_business: false } } })
    const denied = fakeFetch({ [`GET ${GRAPH}/u_1`]: { status: 400, body: { error: { message: 'User consent is required', code: 230 } } } })
    expect(await provider(yes.fetchImpl).checkFollowStatus(ctx, 'u_1')).toBe('following')
    expect(await provider(no.fetchImpl).checkFollowStatus(ctx, 'u_1')).toBe('not_following')
    expect(await provider(denied.fetchImpl).checkFollowStatus(ctx, 'u_1')).toBe('unknown')
  })

  it('lists posts and Reels', async () => {
    const { fetchImpl } = fakeFetch({
      [`GET ${GRAPH}/me/media`]: {
        body: { data: [{ id: 'm1', media_product_type: 'REELS', caption: 'New', permalink: 'https://instagram.com/p/1', timestamp: '2026-11-30T07:00:00+0000' }] },
      },
    })
    const [post] = await provider(fetchImpl).getPosts(ctx)
    expect(post).toMatchObject({ providerPostId: 'm1', kind: 'reel', caption: 'New' })
  })

  it('lists recent comments on recent posts for the safety-net check', async () => {
    const { fetchImpl } = fakeFetch({
      [`GET ${GRAPH}/me/media`]: { body: { data: [{ id: 'm1' }] } },
      [`GET ${GRAPH}/m1/comments`]: {
        body: {
          data: [
            { id: 'c_new', text: 'PRICE', timestamp: '2026-11-30T07:30:00+0000', from: { id: 'u1', username: 'fan' } },
            { id: 'c_old', text: 'old', timestamp: '2026-11-29T07:30:00+0000', from: { id: 'u2', username: 'old.fan' } },
          ],
        },
      },
    })
    const events = await provider(fetchImpl).listRecentComments!(ctx, { since: new Date('2026-11-30T07:00:00Z'), mediaLimit: 5 })
    expect(events.map((e) => e.objectId)).toEqual(['c_new'])
    expect(events[0]).toMatchObject({ accountProviderId: IG, kind: 'comment', postId: 'm1', actor: { providerUserId: 'u1', username: 'fan' } })
  })
})

describe('Instagram Login: taps', () => {
  it('reads one person\'s thread as a backup when a tap notification is missing', async () => {
    const { calls, fetchImpl } = fakeFetch({
      [`GET ${GRAPH}/me/conversations`]: { body: { data: [{ id: 'T-1' }] } },
      [`GET ${GRAPH}/T-1/messages`]: {
        body: { data: [{ id: 'mid-3', message: "I'm following ✅", from: { id: 'IGSID-7', username: 'waqar' }, created_time: '2026-12-04T11:48:26+0000' }] },
      },
    })
    const result = await provider(fetchImpl).listMessagesFrom!(ctx, { userId: 'IGSID-7', since: new Date('2026-12-04T11:48:00Z') })
    expect(result.threadId).toBe('T-1')
    expect(result.events).toEqual([expect.objectContaining({ kind: 'postback', objectId: 'mid-3', text: "I'm following ✅" })])
    // Instagram Login honours user_id, so only that person's thread is looked up.
    expect(new URL(calls[0]?.url ?? '').searchParams.get('user_id')).toBe('IGSID-7')
  })

  it("returns only the person's messages, never the account's own button card, whatever id Instagram shows for the account", async () => {
    const { fetchImpl } = fakeFetch({
      [`GET ${GRAPH}/me/conversations`]: { body: { data: [{ id: 'T-1' }] } },
      [`GET ${GRAPH}/T-1/messages`]: {
        body: {
          data: [
            { id: 'mid-card', message: "Tap the button and I'll send it over 👇", from: { id: '9001', username: 'maya.bakes' }, created_time: '2026-12-04T11:48:10+0000' },
            { id: 'mid-tap', message: "I'm following ✅", from: { id: 'IGSID-7', username: 'waqar' }, created_time: '2026-12-04T11:48:26+0000' },
          ],
        },
      },
    })
    const since = new Date('2026-12-04T11:48:00Z')
    const byId = await provider(fetchImpl).listMessagesFrom!(ctx, { userId: 'IGSID-7', since })
    expect(byId.events.map((e) => e.objectId)).toEqual(['mid-tap'])
    // The id from a comment may differ from the person's messaging id: their username still recognises them.
    const byUsername = await provider(fetchImpl).listMessagesFrom!(ctx, { userId: 'comment-id-7', username: 'waqar', since })
    expect(byUsername.events.map((e) => e.objectId)).toEqual(['mid-tap'])
  })

  it('accepts notifications signed with the Instagram app secret or the Meta app secret', () => {
    const rawBody = '{"object":"instagram","entry":[]}'
    const signed = (key: string) => ({ rawBody, headers: new Headers({ 'x-hub-signature-256': hubSignature(key, rawBody) }) })
    expect(provider().verifyWebhook(signed('ig-secret'))).toBe(true)
    expect(provider().verifyWebhook(signed('meta-secret'))).toBe(true)
    expect(provider().verifyWebhook(signed('nope'))).toBe(false)
  })

  it('reads button taps from notifications', () => {
    const events = provider().normalizeWebhookEvent({
      object: 'instagram',
      entry: [
        {
          id: IG,
          time: 1_764_000_000,
          messaging: [{ sender: { id: 'u1' }, recipient: { id: IG }, timestamp: 1_764_000_003_000, postback: { mid: 'mid3', title: "I'm following ✅", payload: 'autodm:x:y' } }],
        },
      ],
    })
    expect(events[0]).toMatchObject({ kind: 'postback', objectId: 'mid3', payload: 'autodm:x:y', accountProviderId: IG })
  })
})

// Live 2026-12-04: the connection failed with "Unsupported request - method type: get" and the log
// couldn't say which step. Each step now names itself, and both addresses' answers are kept.
describe('Instagram Login: saying which step failed', () => {
  const refused = { status: 400, body: { error: { message: 'Unsupported request - method type: get', code: 100, error_subcode: 33, fbtrace_id: 'TRACE1' } } }

  it('names the 60-day key step and keeps both addresses\' answers', async () => {
    const { fetchImpl } = fakeFetch({
      'POST https://api.instagram.com/oauth/access_token': { body: { access_token: 'short' } },
      'GET https://graph.instagram.com/access_token': refused,
      [`GET ${GRAPH}/access_token`]: { status: 400, body: { error: { message: 'Other answer', code: 100, fbtrace_id: 'TRACE2' } } },
    })
    const err = await provider(fetchImpl).exchangeCode({ code: 'C', redirectUri: 'r' }).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ProviderError)
    expect((err as Error).message).toMatch(/60-day key/)
    expect((err as Error).message).toContain('Unsupported request - method type: get')
    expect((err as Error).message).toContain('Other answer')
    expect((err as Error).message).toContain('TRACE1')
    expect((err as Error).message).not.toContain('short')
  })

  it('names the profile step', async () => {
    const { fetchImpl } = fakeFetch({
      'POST https://api.instagram.com/oauth/access_token': { body: { access_token: 'short' } },
      'GET https://graph.instagram.com/access_token': { body: { access_token: 'IGAA-long', expires_in: 100 } },
      [`GET ${GRAPH}/me`]: refused,
    })
    const err = await provider(fetchImpl).exchangeCode({ code: 'C', redirectUri: 'r' }).catch((e: unknown) => e)
    expect((err as Error).message).toMatch(/profile/)
    expect((err as ProviderError).providerCode).toBe('graph_100')
  })
})

