import { createHmac } from 'node:crypto'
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
  META_LOGIN_CONFIG_ID: 'cfg-1',
})
const GRAPH = 'https://graph.facebook.com/v27.0'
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

const ctx = { providerAccountId: '17841400000000001', accessToken: 'BISU-token' }

describe('Instagram Unified Login', () => {
  it("opens Meta's login with the AutoDM configuration (no scope list: the configuration decides)", () => {
    const url = new URL(createInstagramProvider(env).authorizationUrl({ state: 'S', redirectUri: 'https://api.example.test/cb' }))
    expect(url.origin + url.pathname).toBe('https://www.facebook.com/v27.0/dialog/oauth')
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: 'app-1',
      config_id: 'cfg-1',
      redirect_uri: 'https://api.example.test/cb',
      response_type: 'code',
      // As in the login URL Meta's dashboard generates for the configuration.
      override_default_response_type: 'true',
      state: 'S',
    })
  })

  it('connects every Instagram account shared during login, with profile details and the login owner id (review I1, I2)', async () => {
    const { calls, fetchImpl } = fakeFetch({
      [`GET ${GRAPH}/oauth/access_token`]: { body: { access_token: 'BISU-token', token_type: 'bearer' } },
      [`GET ${GRAPH}/me/assigned_instagram_accounts`]: { body: { data: [{ id: IG, username: 'maya.bakes' }, { id: 'IG2', username: 'maya.cakes' }] } },
      [`GET ${GRAPH}/${IG}`]: { body: { name: 'Maya Bakes', profile_picture_url: 'https://cdn/p.jpg' } },
      [`GET ${GRAPH}/IG2`]: { status: 400, body: { error: { message: 'Unsupported field', code: 100 } } },
      [`GET ${GRAPH}/me`]: { body: { id: 'system-user-1' } },
    })
    const identities = await createInstagramProvider(env, fetchImpl).exchangeCode({ code: 'CODE', redirectUri: 'https://api.example.test/cb' })
    expect(identities).toHaveLength(2)
    expect(identities[0]).toMatchObject({
      providerAccountId: IG,
      username: 'maya.bakes',
      displayName: 'Maya Bakes',
      avatarUrl: 'https://cdn/p.jpg',
      accessToken: 'BISU-token',
      tokenExpiresAt: null,
      tokenOwnerId: 'system-user-1',
      scopes: ['instagram_basic', 'instagram_manage_comments', 'instagram_manage_messages'],
    })
    // A profile lookup that fails still connects the account, with its username.
    expect(identities[1]).toMatchObject({ providerAccountId: 'IG2', username: 'maya.cakes', displayName: 'maya.cakes', avatarUrl: null })
    const exchange = new URL(calls[0]?.url ?? '')
    expect(Object.fromEntries(exchange.searchParams)).toMatchObject({ client_id: 'app-1', client_secret: 'meta-secret', code: 'CODE', redirect_uri: 'https://api.example.test/cb' })
    const assigned = new URL(calls.find((c) => c.url.includes('assigned_instagram_accounts'))?.url ?? '')
    expect(assigned.searchParams.get('fields')).toBe('id,username')
  })

  it('says each account was connected with Unified Login', async () => {
    const { fetchImpl } = fakeFetch({
      [`GET ${GRAPH}/oauth/access_token`]: { body: { access_token: 'BISU-token' } },
      [`GET ${GRAPH}/me/assigned_instagram_accounts`]: { body: { data: [{ id: IG, username: 'maya.bakes' }] } },
      [`GET ${GRAPH}/${IG}`]: { body: { name: 'Maya Bakes' } },
      [`GET ${GRAPH}/me`]: { body: { id: 'system-user-1' } },
    })
    const [identity] = await createInstagramProvider(env, fetchImpl).exchangeCode({ code: 'CODE', redirectUri: 'r' })
    expect(identity?.login).toBe('unified')
  })

  it('proves every call with the app secret, as apps with "Require app secret" need (review recommendation)', async () => {
    const { calls, fetchImpl } = fakeFetch({ [`POST ${GRAPH}/${IG}/messages`]: { body: { message_id: 'm' } } })
    await createInstagramProvider(env, fetchImpl).sendDirectMessage(ctx, 'u', { text: 'Hi' })
    const url = new URL(calls[0]?.url ?? '')
    expect(url.searchParams.get('appsecret_proof')).toBe(createHmac('sha256', 'meta-secret').update('BISU-token').digest('hex'))
  })

  it('stops comment notifications on disconnect (review I3)', async () => {
    const { calls, fetchImpl } = fakeFetch({ [`DELETE ${GRAPH}/${IG}/subscribed_apps`]: { body: { success: true } } })
    await createInstagramProvider(env, fetchImpl).revoke(ctx)
    expect(calls[0]).toMatchObject({ method: 'DELETE' })
    expect(calls[0]?.url).toContain(`/${IG}/subscribed_apps`)
  })

  it('refuses when no Instagram account was shared during login', async () => {
    const { fetchImpl } = fakeFetch({
      [`GET ${GRAPH}/oauth/access_token`]: { body: { access_token: 'BISU-token' } },
      [`GET ${GRAPH}/me/assigned_instagram_accounts`]: { body: { data: [] } },
    })
    await expect(createInstagramProvider(env, fetchImpl).exchangeCode({ code: 'C', redirectUri: 'r' })).rejects.toBeInstanceOf(ValidationError)
  })

  it('cannot renew access (it never expires); a renewal attempt waits instead of expiring the account (review M3)', async () => {
    const { calls, fetchImpl } = fakeFetch({})
    await expect(createInstagramProvider(env, fetchImpl).refreshAccessToken('BISU-token')).rejects.toMatchObject({ providerCode: 'token_not_renewable', retryable: true })
    expect(calls).toEqual([])
  })
})

describe('Instagram sends', () => {
  it('replies to a comment publicly', async () => {
    const { calls, fetchImpl } = fakeFetch({ [`POST ${GRAPH}/c_1/replies`]: { body: { id: 'r_1' } } })
    expect(await createInstagramProvider(env, fetchImpl).sendPublicCommentReply(ctx, 'c_1', 'Thanks!')).toEqual({ id: 'r_1' })
    expect(new URLSearchParams(calls[0]?.body ?? '').get('message')).toBe('Thanks!')
  })

  it('sends a private reply to the commenter, with quick replies', async () => {
    const { calls, fetchImpl } = fakeFetch({ [`POST ${GRAPH}/${IG}/messages`]: { body: { recipient_id: 'u', message_id: 'm_1' } } })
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

  it('sends two real buttons as a button card: open the profile, and the tap AutoDM waits for (2026-11-30)', async () => {
    const { calls, fetchImpl } = fakeFetch({ [`POST ${GRAPH}/${IG}/messages`]: { body: { message_id: 'm_3' } } })
    await createInstagramProvider(env, fetchImpl).sendPrivateReply(ctx, 'c_1', {
      text: 'Tap below',
      buttons: [
        { type: 'url', title: 'Visit profile', url: 'https://www.instagram.com/maya.bakes/' },
        { type: 'postback', title: "I'm following ✅", payload: 'autodm:r:wait' },
      ],
    })
    expect(JSON.parse(calls[0]?.body ?? '{}')).toEqual({
      recipient: { comment_id: 'c_1' },
      message: {
        attachment: {
          type: 'template',
          payload: {
            template_type: 'button',
            text: 'Tap below',
            buttons: [
              { type: 'web_url', url: 'https://www.instagram.com/maya.bakes/', title: 'Visit profile' },
              { type: 'postback', title: "I'm following ✅", payload: 'autodm:r:wait' },
            ],
          },
        },
      },
    })
  })

  it('falls back to text with a quick reply when Instagram refuses the button card (2026-11-30)', async () => {
    const calls: string[] = []
    const fetchImpl = (async (_input: string | URL | Request, init?: RequestInit) => {
      calls.push(typeof init?.body === 'string' ? init.body : '')
      const refused = calls.length === 1
      return new Response(JSON.stringify(refused ? { error: { message: 'Invalid parameter', code: 100 } } : { message_id: 'm_4' }), {
        status: refused ? 400 : 200,
        headers: { 'content-type': 'application/json' },
      })
    }) as typeof fetch
    const res = await createInstagramProvider(env, fetchImpl).sendPrivateReply(ctx, 'c_1', {
      text: 'Tap below',
      buttons: [
        { type: 'url', title: 'Visit profile', url: 'https://www.instagram.com/maya.bakes/' },
        { type: 'postback', title: "I'm following ✅", payload: 'autodm:r:wait' },
      ],
    })
    expect(res).toEqual({ id: 'm_4' })
    expect(JSON.parse(calls[1] ?? '{}')).toEqual({
      recipient: { comment_id: 'c_1' },
      message: {
        text: 'Tap below\n\nVisit profile: https://www.instagram.com/maya.bakes/',
        quick_replies: [{ content_type: 'text', title: "I'm following ✅", payload: 'autodm:r:wait' }],
      },
    })
  })

  it('does not retry the plain version for refusals that are about the person or the account', async () => {
    const { calls, fetchImpl } = fakeFetch({
      [`POST ${GRAPH}/${IG}/messages`]: { status: 403, body: { error: { message: '(#200) The account owner has disabled access to Instagram Direct Messaging Outside of Instagram App.', code: 200 } } },
    })
    const message = { text: 'Tap', buttons: [{ type: 'postback' as const, title: 'Yes', payload: 'p' }] }
    await expect(createInstagramProvider(env, fetchImpl).sendPrivateReply(ctx, 'c_1', message)).rejects.toMatchObject({ providerCode: 'messages_access_off' })
    expect(calls).toHaveLength(1)
  })

  it('sends a direct message to a person', async () => {
    const { calls, fetchImpl } = fakeFetch({ [`POST ${GRAPH}/${IG}/messages`]: { body: { message_id: 'm_2' } } })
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
      [`GET ${GRAPH}/${IG}/media`]: {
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
    const { calls, fetchImpl } = fakeFetch({ [`POST ${GRAPH}/${IG}/subscribed_apps`]: { body: { success: true } } })
    await createInstagramProvider(env, fetchImpl).subscribeToWebhooks(ctx)
    expect(calls[0]?.url).toContain('subscribed_fields=comments%2Cmessages%2Cmessaging_postbacks')
  })

  it('also accepts signatures made with the Instagram app secret when it is set (webhooks set up on the Instagram-login tab)', () => {
    const rawBody = '{"object":"instagram","entry":[]}'
    const signed = { rawBody, headers: new Headers({ 'x-hub-signature-256': hubSignature('ig-secret', rawBody) }) }
    expect(createInstagramProvider(env).verifyWebhook(signed)).toBe(false)
    expect(createInstagramProvider({ ...env, INSTAGRAM_APP_SECRET: 'ig-secret' }).verifyWebhook(signed)).toBe(true)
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

  it('is not offered without the login configuration (review M4)', () => {
    const { META_LOGIN_CONFIG_ID: _omit, ...partial } = env
    expect(providerCatalog(partial).providers.find((p) => p.id === 'instagram')).toMatchObject({ available: false })
  })
})

describe('Instagram comment check (polling fallback)', () => {
  it('lists recent comments on recent posts as comment events, newest window only', async () => {
    const since = new Date('2026-11-30T07:00:00Z')
    const { calls, fetchImpl } = fakeFetch({
      [`GET ${GRAPH}/${IG}/media`]: { body: { data: [{ id: 'm1' }, { id: 'm2' }] } },
      [`GET ${GRAPH}/m1/comments`]: {
        body: {
          data: [
            { id: 'c_new', text: 'PRICE', timestamp: '2026-11-30T07:30:00+0000', from: { id: 'u1', username: 'fan' } },
            { id: 'c_old', text: 'old', timestamp: '2026-11-29T07:30:00+0000', from: { id: 'u2', username: 'old.fan' } },
          ],
        },
      },
      [`GET ${GRAPH}/m2/comments`]: { body: { data: [] } },
    })
    const events = await createInstagramProvider(env, fetchImpl).listRecentComments!(ctx, { since, mediaLimit: 5 })
    expect(events).toEqual([
      expect.objectContaining({
        provider: 'instagram',
        accountProviderId: IG,
        kind: 'comment',
        objectId: 'c_new',
        postId: 'm1',
        text: 'PRICE',
        actor: { providerUserId: 'u1', username: 'fan' },
        isEcho: false,
      }),
    ])
    expect(new URL(calls[0]?.url ?? '').searchParams.get('limit')).toBe('5')
  })
})

describe('Unified Login webhooks', () => {
  it('reads comments that carry comment_id instead of id', () => {
    const events = createInstagramProvider(env).normalizeWebhookEvent({
      object: 'instagram',
      entry: [{ id: IG, time: 1_764_000_000, changes: [{ field: 'comments', value: { from: { id: 'u1', username: 'fan' }, comment_id: 'c9', text: 'PRICE', media: { id: 'm1' } } }] }],
    })
    expect(events[0]).toMatchObject({ kind: 'comment', objectId: 'c9', actor: { providerUserId: 'u1' }, postId: 'm1', text: 'PRICE' })
  })
})

describe('Instagram messages check (live test 2026-11-30)', () => {
  const blocked = {
    status: 403,
    body: { error: { message: '(#200) The account owner has disabled access to Instagram Direct Messaging Outside of Instagram App.', type: 'OAuthException', code: 200 } },
  }

  it('reads one conversation to learn whether messages are allowed', async () => {
    const { calls, fetchImpl } = fakeFetch({ [`GET ${GRAPH}/${IG}/conversations`]: { body: { data: [] } } })
    expect(await createInstagramProvider(env, fetchImpl).checkMessagingAccess(ctx)).toBe(true)
    const url = new URL(calls[0]?.url ?? '')
    expect(url.searchParams.get('platform')).toBe('instagram')
    expect(url.searchParams.get('appsecret_proof')).toMatch(/^[0-9a-f]{64}$/)
  })

  it('answers false when the account switched messages off', async () => {
    const { fetchImpl } = fakeFetch({ [`GET ${GRAPH}/${IG}/conversations`]: blocked })
    expect(await createInstagramProvider(env, fetchImpl).checkMessagingAccess(ctx)).toBe(false)
  })

  it('passes other errors on instead of guessing', async () => {
    const { fetchImpl } = fakeFetch({ [`GET ${GRAPH}/${IG}/conversations`]: { status: 400, body: { error: { message: 'Invalid', code: 190 } } } })
    await expect(createInstagramProvider(env, fetchImpl).checkMessagingAccess(ctx)).rejects.toMatchObject({ providerCode: 'token_invalid' })
  })
})

// Meta keeps every tap in the conversation even when it sends no message notification, so AutoDM
// reads the thread of the person it's waiting on. Conversation reads are slow (1.5–10 s), so the thread
// is found once and then read on its own.
describe('messages from one person (tap check without message notifications)', () => {
  const since = new Date('2026-12-04T11:48:20Z')
  const threads = { data: [{ id: 'T-other', participants: { data: [{ id: IG, username: 'shop' }, { id: 'IGSID-1', username: 'someone' }] } }, { id: 'T-waqar', participants: { data: [{ id: IG, username: 'shop' }, { id: 'IGSID-7', username: 'waqar' }] } }] }
  const messages = {
    data: [
      { id: 'mid-3', message: "I'm following ✅", from: { id: 'IGSID-7', username: 'waqar' }, created_time: '2026-12-04T11:48:26+0000' },
      { id: 'mid-2', message: '', from: { id: IG, username: 'shop' }, created_time: '2026-12-04T11:48:22+0000' },
      { id: 'mid-1', message: 'old tap', from: { id: 'IGSID-7', username: 'waqar' }, created_time: '2026-12-04T11:25:22+0000' },
    ],
  }
  const tapEvent = {
    provider: 'instagram',
    accountProviderId: IG,
    kind: 'postback',
    actor: { providerUserId: 'IGSID-7', username: 'waqar' },
    objectId: 'mid-3',
    text: "I'm following ✅",
    occurredAt: new Date('2026-12-04T11:48:26Z'),
    isEcho: false,
  }

  it("finds the person's thread, then returns their messages since the button as taps, with the thread to reuse", async () => {
    const { calls, fetchImpl } = fakeFetch({
      [`GET ${GRAPH}/${IG}/conversations`]: { body: threads },
      [`GET ${GRAPH}/T-waqar/messages`]: { body: messages },
    })
    const result = await createInstagramProvider(env, fetchImpl).listMessagesFrom!(ctx, { userId: 'IGSID-7', username: 'waqar', since })
    expect(result).toEqual({ events: [tapEvent], threadId: 'T-waqar' })
    const lookup = new URL(calls[0]!.url)
    expect(lookup.searchParams.get('platform')).toBe('instagram')
    // Only who is in each thread: loading every thread's messages took ~10 s.
    expect(lookup.searchParams.get('fields')).toBe('participants')
    expect(new URL(calls[1]!.url).searchParams.get('appsecret_proof')).toBeTruthy()
  })

  it('reads only the remembered thread on later checks', async () => {
    const { calls, fetchImpl } = fakeFetch({ [`GET ${GRAPH}/T-waqar/messages`]: { body: messages } })
    const result = await createInstagramProvider(env, fetchImpl).listMessagesFrom!(ctx, { userId: 'IGSID-7', since, threadId: 'T-waqar' })
    expect(result).toEqual({ events: [tapEvent], threadId: 'T-waqar' })
    expect(calls).toHaveLength(1)
  })

  it('looks the thread up again when the remembered one is gone', async () => {
    const { calls, fetchImpl } = fakeFetch({
      [`GET ${GRAPH}/T-old/messages`]: { status: 400, body: { error: { message: 'Unsupported get request', code: 100 } } },
      [`GET ${GRAPH}/${IG}/conversations`]: { body: threads },
      [`GET ${GRAPH}/T-waqar/messages`]: { body: messages },
    })
    const result = await createInstagramProvider(env, fetchImpl).listMessagesFrom!(ctx, { userId: 'IGSID-7', since, threadId: 'T-old' })
    expect(result.threadId).toBe('T-waqar')
    expect(calls).toHaveLength(3)
  })

  it("finds the thread by username when the commenter's id isn't their messaging id", async () => {
    const { fetchImpl } = fakeFetch({ [`GET ${GRAPH}/${IG}/conversations`]: { body: threads }, [`GET ${GRAPH}/T-waqar/messages`]: { body: messages } })
    const result = await createInstagramProvider(env, fetchImpl).listMessagesFrom!(ctx, { userId: 'COMMENT-ID-9', username: 'waqar', since })
    expect(result.threadId).toBe('T-waqar')
    expect(result.events.map((e) => e.objectId)).toEqual(['mid-3'])
  })

  it('returns nothing when the person has no thread yet', async () => {
    const { fetchImpl } = fakeFetch({ [`GET ${GRAPH}/${IG}/conversations`]: { body: { data: [] } } })
    expect(await createInstagramProvider(env, fetchImpl).listMessagesFrom!(ctx, { userId: 'IGSID-7', since })).toEqual({ events: [], threadId: null })
  })
})

// Every Meta answer says how much of the app's hourly allowance is used (X-App-Usage). The allowance is
// shared with VOYCELL's other features, so background reads stop well before it runs out.
describe("Meta's usage meter", () => {
  const answering = (usage: Record<string, number>) =>
    (async () =>
      new Response(JSON.stringify({ recipient_id: 'u', message_id: 'm1' }), {
        status: 200,
        headers: { 'content-type': 'application/json', 'x-app-usage': JSON.stringify(usage) },
      })) as typeof fetch

  it('refuses background reads while the app is near its hourly limit, and allows them once it drops', async () => {
    const busy = createInstagramProvider(env, answering({ call_count: 10, total_cputime: 5, total_time: 82 }))
    await busy.sendDirectMessage(ctx, 'u', { text: 'Hi' })
    await expect(busy.listMessagesFrom!(ctx, { userId: 'u', since: new Date(0), threadId: 'T' })).rejects.toMatchObject({ providerCode: 'rate_limited' })
    await expect(busy.listRecentComments!(ctx, { since: new Date(0), mediaLimit: 1 })).rejects.toMatchObject({ providerCode: 'rate_limited' })

    const calm = createInstagramProvider(env, answering({ call_count: 10, total_cputime: 5, total_time: 20 }))
    await calm.sendDirectMessage(ctx, 'u', { text: 'Hi' })
    await expect(calm.listMessagesFrom!(ctx, { userId: 'u', since: new Date(0), threadId: 'T' })).resolves.toMatchObject({ threadId: 'T' })
  })
})
