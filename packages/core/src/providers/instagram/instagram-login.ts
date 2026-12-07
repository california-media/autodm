import type { Env } from '../../env.ts'
import { ProviderError, ValidationError } from '../../errors.ts'
import { INSTAGRAM_CAPABILITIES } from '../mock.ts'
import { verifyHubSignature } from '../signature.ts'
import type { NormalizedEvent } from '../events.ts'
import type { OutboundMessage, ProviderContext, SocialProvider } from '../types.ts'
import type { GraphError } from './errors.ts'
import { graphRequest, withQuery } from './graph.ts'
import { normalizeInstagramPayload } from './normalize.ts'
import { assertRoomForBackgroundReads, cardRefused, formEncode, kindOf, messageBody, plainVersion } from './shared.ts'
import type { CommentItem, MediaItem, ThreadMessage } from './shared.ts'

/** Instagram Login permissions (App Review asks for these three). */
export const INSTAGRAM_LOGIN_SCOPES = ['instagram_business_basic', 'instagram_business_manage_comments', 'instagram_business_manage_messages']

type InstagramLoginEnv = Pick<Env, 'META_GRAPH_VERSION'> & Partial<Pick<Env, 'INSTAGRAM_APP_ID' | 'INSTAGRAM_APP_SECRET' | 'META_APP_SECRET'>>

interface TokenResponse {
  access_token: string
  expires_in?: number
  permissions?: string | string[]
}

/** The code exchange may answer `{access_token, …}` or `{data: [{access_token, …}]}`; accept both. */
type ShortTokenResponse = TokenResponse | { data: TokenResponse[] }

interface MeResponse {
  id?: string | number
  user_id?: string | number
  username?: string
  name?: string
  profile_picture_url?: string
  account_type?: string
}

const PROFESSIONAL = new Set(['BUSINESS', 'MEDIA_CREATOR'])

/** The error's message plus Meta's own code, subcode and trace id when Meta sent them. */
function described(err: ProviderError): string {
  const meta = err.cause as GraphError | undefined
  if (!meta || typeof meta !== 'object' || err.cause instanceof Error) return err.message
  const parts = [
    meta.code !== undefined ? `code ${meta.code}` : '',
    meta.error_subcode !== undefined ? `subcode ${meta.error_subcode}` : '',
    meta.type ? `type ${meta.type}` : '',
    meta.fbtrace_id ? `trace ${meta.fbtrace_id}` : '',
  ].filter(Boolean)
  return parts.length ? `${err.message} (${parts.join(', ')})` : err.message
}

/** An id as text, or null. A number is only trusted while it's exact: a 17-digit id read from JSON isn't. */
function exactId(value: unknown): string | null {
  if (typeof value === 'string') return value === '' ? null : value
  if (typeof value === 'number' && Number.isSafeInteger(value)) return String(value)
  return null
}

function unwrapToken(res: ShortTokenResponse): TokenResponse {
  const token = 'data' in res ? res.data[0] : res
  if (!token?.access_token) throw new ValidationError('Instagram did not return an access key', { reason: 'instagram_token' })
  return token
}

function grantedScopes(permissions: TokenResponse['permissions']): string[] {
  const list = Array.isArray(permissions) ? permissions : (permissions ?? '').split(',')
  const granted = list.map((p) => p.trim()).filter(Boolean)
  return granted.length ? granted : [...INSTAGRAM_LOGIN_SCOPES]
}

/**
 * Instagram API with Instagram Login (owner decision 2026-12-04, option C; like ManyChat):
 * - creators log in with Instagram itself: no Facebook Page and no Facebook business needed, only an
 *   Instagram Business or Creator account;
 * - Meta sends comment, message and button-tap notifications for these accounts (signed with the
 *   Instagram app secret), so taps don't depend on reading conversations;
 * - the key lasts 60 days and is renewed by the daily refresh job;
 * - every call goes to graph.instagram.com as the account itself (`me`).
 * Keys from this login start with "IG"; Unified Login's start with "EAA" (see dispatch.ts).
 */
export function createInstagramLoginProvider(env: InstagramLoginEnv, fetchImpl: typeof fetch = fetch): SocialProvider {
  const appId = env.INSTAGRAM_APP_ID ?? ''
  const appSecret = env.INSTAGRAM_APP_SECRET ?? ''
  // Notifications for Instagram Login are signed with the Instagram app secret; ones set up on the Meta
  // app itself, with the Meta app secret. Both belong to us.
  const webhookSecrets = [appSecret, env.META_APP_SECRET].filter((k): k is string => Boolean(k))
  const graph = `https://graph.instagram.com/${env.META_GRAPH_VERSION}`
  const expiresAt = (seconds: number | undefined) => (seconds ? new Date(Date.now() + seconds * 1000) : null)
  const auth = (accessToken: string) => ({ access_token: accessToken })

  const post = <T>(path: string, ctx: ProviderContext, body: Record<string, unknown>, form = false) =>
    graphRequest<T>(fetchImpl, withQuery(`${graph}${path}`, auth(ctx.accessToken)), {
      method: 'POST',
      headers: { 'content-type': form ? 'application/x-www-form-urlencoded' : 'application/json' },
      body: form ? formEncode(body) : JSON.stringify(body),
    })

  const sendMessage = async (ctx: ProviderContext, recipient: Record<string, string>, message: OutboundMessage) => {
    const send = (m: OutboundMessage) => post<{ message_id: string }>('/me/messages', ctx, { recipient, message: messageBody(m) })
    try {
      return { id: (await send(message)).message_id }
    } catch (err) {
      if (!message.buttons?.length || !cardRefused(err)) throw err
      return { id: (await send(plainVersion(message))).message_id }
    }
  }

  // Getting and renewing the 60-day key. Meta documents the unversioned address; the live test of
  // 2026-11-30 got "Unsupported request - method type: get" there, so the versioned one is tried before
  // giving up. A temporary failure isn't retried here: the caller tries again later.
  const tokenCall = async (path: string, params: Record<string, string>) => {
    try {
      return await graphRequest<TokenResponse>(fetchImpl, withQuery(`https://graph.instagram.com${path}`, params))
    } catch (first) {
      if (!(first instanceof ProviderError) || first.retryable) throw first
      try {
        return await graphRequest<TokenResponse>(fetchImpl, withQuery(`${graph}${path}`, params))
      } catch (second) {
        // Keep both answers: which address said what is the clue when this fails live.
        if (!(second instanceof ProviderError)) throw second
        throw new ProviderError(`${described(first)} | versioned address: ${described(second)}`, second.providerCode, second.retryable, { cause: second })
      }
    }
  }

  /** Names the connection step in the error, so the log says where Meta refused (never any key). */
  const step = async <T>(name: string, run: () => Promise<T>): Promise<T> => {
    try {
      return await run()
    } catch (err) {
      if (!(err instanceof ProviderError)) throw err
      throw new ProviderError(`Instagram Login, ${name}: ${described(err)}`, err.providerCode, err.retryable, { cause: err })
    }
  }
  const longLived = (shortToken: string) =>
    tokenCall('/access_token', { grant_type: 'ig_exchange_token', client_secret: appSecret, access_token: shortToken })

  return {
    id: 'instagram',
    name: 'Instagram',
    capabilities: () => [...INSTAGRAM_CAPABILITIES],

    authorizationUrl: ({ state, redirectUri }) =>
      withQuery('https://www.instagram.com/oauth/authorize', {
        client_id: appId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: INSTAGRAM_LOGIN_SCOPES.join(','),
        state,
      }),

    exchangeCode: async ({ code, redirectUri }) => {
      const short = unwrapToken(
        await step('code exchange', () =>
          graphRequest<ShortTokenResponse>(fetchImpl, 'https://api.instagram.com/oauth/access_token', {
            method: 'POST',
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ client_id: appId, client_secret: appSecret, grant_type: 'authorization_code', redirect_uri: redirectUri, code }).toString(),
          }),
        ),
      )
      const long = await step('60-day key exchange', () => longLived(short.access_token))
      const me = await step('profile read', () => graphRequest<MeResponse>(
        fetchImpl,
        withQuery(`${graph}/me`, { fields: 'id,user_id,username,name,profile_picture_url,account_type', ...auth(long.access_token) }),
      ))
      if (!PROFESSIONAL.has((me.account_type ?? '').toUpperCase())) {
        throw new ValidationError('Only Instagram Business or Creator accounts can be connected', { reason: 'instagram_account_type' })
      }
      // `user_id` is the professional-account id webhooks use (the same id Unified Login uses).
      const accountId = exactId(me.user_id)
      if (!accountId) throw new ValidationError('Instagram did not return the account id', { reason: 'instagram_account_id' })
      const username = me.username ?? ''
      const scopedId = exactId(me.id)
      return [
        {
          providerAccountId: accountId,
          ...(scopedId && scopedId !== accountId ? { providerScopedId: scopedId } : {}),
          username,
          displayName: me.name ?? username,
          avatarUrl: me.profile_picture_url ?? null,
          accessToken: long.access_token,
          tokenExpiresAt: expiresAt(long.expires_in),
          scopes: grantedScopes(short.permissions),
          login: 'instagram',
        },
      ]
    },

    refreshAccessToken: async (accessToken) => {
      const fresh = await tokenCall('/refresh_access_token', { grant_type: 'ig_refresh_token', ...auth(accessToken) })
      return { accessToken: fresh.access_token, tokenExpiresAt: expiresAt(fresh.expires_in) }
    },

    // Stop this account's events reaching AutoDM. The person removes the app itself in Instagram
    // (Settings → Apps and websites); Meta then calls our deauthorize callback.
    revoke: async (ctx) => {
      await graphRequest(fetchImpl, withQuery(`${graph}/me/subscribed_apps`, auth(ctx.accessToken)), { method: 'DELETE' })
    },

    subscribeToWebhooks: async (ctx) => {
      await graphRequest(
        fetchImpl,
        withQuery(`${graph}/me/subscribed_apps`, { subscribed_fields: 'comments,messages,messaging_postbacks', ...auth(ctx.accessToken) }),
        { method: 'POST' },
      )
    },

    getPosts: async (ctx, opts = {}) => {
      const res = await graphRequest<{ data?: MediaItem[] }>(
        fetchImpl,
        withQuery(`${graph}/me/media`, {
          fields: 'id,caption,media_product_type,media_type,permalink,thumbnail_url,media_url,timestamp',
          limit: opts.limit ?? 25,
          ...auth(ctx.accessToken),
        }),
      )
      return (res.data ?? []).map((m) => ({
        providerPostId: m.id,
        kind: kindOf(m),
        caption: m.caption ?? null,
        thumbnailUrl: m.thumbnail_url ?? m.media_url ?? null,
        permalink: m.permalink ?? null,
        postedAt: m.timestamp ? new Date(m.timestamp) : new Date(0),
      }))
    },

    sendPublicCommentReply: async (ctx, commentId, text) => {
      const res = await post<{ id: string }>(`/${encodeURIComponent(commentId)}/replies`, ctx, { message: text }, true)
      return { id: res.id }
    },

    sendPrivateReply: async (ctx, commentId, message) => sendMessage(ctx, { comment_id: commentId }, message),

    sendDirectMessage: async (ctx, recipientId, message) => sendMessage(ctx, { id: recipientId }, message),

    checkFollowStatus: async (ctx, userId) => {
      try {
        const res = await graphRequest<{ is_user_follow_business?: boolean }>(
          fetchImpl,
          withQuery(`${graph}/${encodeURIComponent(userId)}`, { fields: 'is_user_follow_business', ...auth(ctx.accessToken) }),
        )
        if (res.is_user_follow_business === true) return 'following'
        if (res.is_user_follow_business === false) return 'not_following'
        return 'unknown'
      } catch {
        // Instagram only answers after the person has messaged the account (spec §10.4). Never guess.
        return 'unknown'
      }
    },

    // A refused read here means sends would be refused too, so the account page can warn without messaging anyone.
    checkMessagingAccess: async (ctx) => {
      try {
        await graphRequest<unknown>(fetchImpl, withQuery(`${graph}/me/conversations`, { platform: 'instagram', limit: 1, fields: 'id', ...auth(ctx.accessToken) }))
        return true
      } catch (err) {
        if (err instanceof ProviderError && err.providerCode === 'messages_access_off') return false
        throw err
      }
    },

    listRecentComments: async (ctx, { since, mediaLimit }) => {
      assertRoomForBackgroundReads()
      const media = await graphRequest<{ data?: { id: string }[] }>(fetchImpl, withQuery(`${graph}/me/media`, { fields: 'id', limit: mediaLimit, ...auth(ctx.accessToken) }))
      const events: NormalizedEvent[] = []
      for (const m of media.data ?? []) {
        const res = await graphRequest<{ data?: CommentItem[] }>(
          fetchImpl,
          withQuery(`${graph}/${encodeURIComponent(m.id)}/comments`, { fields: 'id,text,timestamp,from{id,username}', limit: 50, ...auth(ctx.accessToken) }),
        )
        for (const c of res.data ?? []) {
          const at = c.timestamp ? new Date(c.timestamp) : null
          if (!at || at < since || !c.from?.id) continue
          events.push({
            provider: 'instagram',
            accountProviderId: ctx.providerAccountId,
            kind: 'comment',
            actor: { providerUserId: c.from.id, ...(c.from.username ? { username: c.from.username } : {}) },
            objectId: c.id,
            postId: m.id,
            ...(c.text !== undefined ? { text: c.text } : {}),
            occurredAt: at,
            isEcho: false,
          })
        }
      }
      return events
    },

    // Backup only: with Instagram Login Meta sends tap notifications. Here `user_id` is honoured, so the
    // person's thread is found directly; it's remembered all the same (reads are slow).
    listMessagesFrom: async (ctx, { userId, username, since, threadId }) => {
      assertRoomForBackgroundReads()
      const readThread = (id: string) =>
        graphRequest<{ data?: ThreadMessage[] }>(
          fetchImpl,
          withQuery(`${graph}/${encodeURIComponent(id)}/messages`, { fields: 'id,message,from,created_time', limit: 10, ...auth(ctx.accessToken) }),
        )
      const findThread = async () => {
        const res = await graphRequest<{ data?: { id?: string }[] }>(
          fetchImpl,
          withQuery(`${graph}/me/conversations`, { platform: 'instagram', user_id: userId, fields: 'id', ...auth(ctx.accessToken) }),
        )
        return res.data?.[0]?.id ?? null
      }

      let thread = threadId ?? null
      let res: { data?: ThreadMessage[] } | null = null
      if (thread) {
        try {
          res = await readThread(thread)
        } catch (err) {
          if (err instanceof ProviderError && err.retryable) throw err
          thread = null
        }
      }
      if (!res) {
        thread = await findThread()
        if (!thread) return { events: [], threadId: null }
        res = await readThread(thread)
      }

      // Keep only the person's own messages. Here the account's messages may carry another id than
      // `providerAccountId`, and the tap check treats whatever is returned as the person's, so our own
      // button card must never come back as their tap.
      const fromPerson = (from: { id?: string; username?: string }) => from.id === userId || (Boolean(username) && from.username === username)
      const events: NormalizedEvent[] = []
      for (const m of res.data ?? []) {
        const at = m.created_time ? new Date(m.created_time) : null
        if (!at || at < since || !m.from?.id || !fromPerson(m.from)) continue
        events.push({
          provider: 'instagram',
          accountProviderId: ctx.providerAccountId,
          kind: 'postback',
          actor: { providerUserId: m.from.id, ...(m.from.username ? { username: m.from.username } : {}) },
          objectId: m.id,
          ...(m.message !== undefined ? { text: m.message } : {}),
          occurredAt: at,
          isEcho: false,
        })
      }
      return { events: events.sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime()), threadId: thread }
    },

    verifyWebhook: ({ rawBody, headers }) => {
      const signature = headers.get('x-hub-signature-256')
      return webhookSecrets.some((key) => verifyHubSignature(key, rawBody, signature))
    },
    normalizeWebhookEvent: (payload) => normalizeInstagramPayload('instagram', payload),
  }
}
