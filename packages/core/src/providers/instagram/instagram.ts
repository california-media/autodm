import type { Env } from '../../env.ts'
import { ValidationError } from '../../errors.ts'
import { INSTAGRAM_CAPABILITIES } from '../mock.ts'
import { verifyHubSignature } from '../signature.ts'
import type { OutboundMessage, ProviderContext, ProviderPost, SocialProvider } from '../types.ts'
import { graphRequest, withQuery } from './graph.ts'
import { normalizeInstagramPayload } from './normalize.ts'

export const INSTAGRAM_SCOPES = [
  'instagram_business_basic',
  'instagram_business_manage_comments',
  'instagram_business_manage_messages',
]

type InstagramEnv = Pick<Env, 'META_APP_ID' | 'META_APP_SECRET' | 'META_GRAPH_VERSION'>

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

interface MediaItem {
  id: string
  caption?: string
  media_product_type?: string
  media_type?: string
  permalink?: string
  thumbnail_url?: string
  media_url?: string
  timestamp?: string
}

const PROFESSIONAL = new Set(['BUSINESS', 'MEDIA_CREATOR'])

function unwrapToken(res: ShortTokenResponse): TokenResponse {
  const token = 'data' in res ? res.data[0] : res
  if (!token?.access_token) throw new ValidationError('Instagram did not return an access key', { reason: 'instagram_token' })
  return token
}

function grantedScopes(permissions: TokenResponse['permissions']): string[] {
  const list = Array.isArray(permissions) ? permissions : (permissions ?? '').split(',')
  const granted = list.map((p) => p.trim()).filter(Boolean)
  return granted.length ? granted : [...INSTAGRAM_SCOPES]
}

function formEncode(body: Record<string, unknown>): string {
  const params = new URLSearchParams()
  for (const [k, v] of Object.entries(body)) params.set(k, String(v))
  return params.toString()
}

function kindOf(item: MediaItem): ProviderPost['kind'] {
  if (item.media_product_type === 'REELS') return 'reel'
  if (item.media_product_type === 'STORY') return 'story'
  if (item.media_type === 'VIDEO') return 'video'
  return 'post'
}

function messageBody(message: OutboundMessage) {
  return {
    text: message.text,
    ...(message.quickReplies?.length
      ? { quick_replies: message.quickReplies.map((q) => ({ content_type: 'text', title: q.title, payload: q.payload })) }
      : {}),
  }
}

/**
 * Instagram API with Instagram Login (spec §9.3): no Facebook Page needed, which suits creators.
 * Implemented against Meta's documented endpoints; live behaviour is verified during the deploy spike.
 */
export function createInstagramProvider(env: InstagramEnv, fetchImpl: typeof fetch = fetch): SocialProvider {
  const appId = env.META_APP_ID ?? ''
  const appSecret = env.META_APP_SECRET ?? ''
  const graph = `https://graph.instagram.com/${env.META_GRAPH_VERSION}`
  const expiresAt = (seconds: number | undefined) => (seconds ? new Date(Date.now() + seconds * 1000) : null)

  const post = <T>(path: string, ctx: ProviderContext, body: Record<string, unknown>, form = false) =>
    graphRequest<T>(fetchImpl, withQuery(`${graph}${path}`, { access_token: ctx.accessToken }), {
      method: 'POST',
      headers: { 'content-type': form ? 'application/x-www-form-urlencoded' : 'application/json' },
      body: form ? formEncode(body) : JSON.stringify(body),
    })

  return {
    id: 'instagram',
    name: 'Instagram',
    capabilities: () => [...INSTAGRAM_CAPABILITIES],

    authorizationUrl: ({ state, redirectUri }) =>
      withQuery('https://www.instagram.com/oauth/authorize', {
        client_id: appId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: INSTAGRAM_SCOPES.join(','),
        state,
      }),

    exchangeCode: async ({ code, redirectUri }) => {
      const short = unwrapToken(
        await graphRequest<ShortTokenResponse>(fetchImpl, 'https://api.instagram.com/oauth/access_token', {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            client_id: appId,
            client_secret: appSecret,
            grant_type: 'authorization_code',
            redirect_uri: redirectUri,
            code,
          }).toString(),
        }),
      )
      const long = await graphRequest<TokenResponse>(
        fetchImpl,
        withQuery('https://graph.instagram.com/access_token', {
          grant_type: 'ig_exchange_token',
          client_secret: appSecret,
          access_token: short.access_token,
        }),
      )
      const me = await graphRequest<MeResponse>(
        fetchImpl,
        withQuery(`${graph}/me`, { fields: 'id,user_id,username,name,profile_picture_url,account_type', access_token: long.access_token }),
      )
      if (!PROFESSIONAL.has((me.account_type ?? '').toUpperCase())) {
        throw new ValidationError('Only Instagram Business or Creator accounts can be connected', { reason: 'instagram_account_type' })
      }
      // `user_id` is the id webhooks use; without it no comment could ever be matched to this account.
      if (me.user_id === undefined || me.user_id === null || String(me.user_id) === '') {
        throw new ValidationError('Instagram did not return the account id', { reason: 'instagram_account_id' })
      }
      const username = me.username ?? ''
      const scopedId = me.id === undefined || me.id === null ? '' : String(me.id)
      return {
        providerAccountId: String(me.user_id),
        ...(scopedId && scopedId !== String(me.user_id) ? { providerScopedId: scopedId } : {}),
        username,
        displayName: me.name ?? username,
        avatarUrl: me.profile_picture_url ?? null,
        accessToken: long.access_token,
        tokenExpiresAt: expiresAt(long.expires_in),
        scopes: grantedScopes(short.permissions),
      }
    },

    refreshAccessToken: async (accessToken) => {
      const fresh = await graphRequest<TokenResponse>(
        fetchImpl,
        withQuery('https://graph.instagram.com/refresh_access_token', { grant_type: 'ig_refresh_token', access_token: accessToken }),
      )
      return { accessToken: fresh.access_token, tokenExpiresAt: expiresAt(fresh.expires_in) }
    },

    revoke: async (accessToken) => {
      await graphRequest(fetchImpl, withQuery(`${graph}/me/permissions`, { access_token: accessToken }), { method: 'DELETE' })
    },

    subscribeToWebhooks: async (ctx) => {
      await graphRequest(
        fetchImpl,
        withQuery(`${graph}/me/subscribed_apps`, {
          subscribed_fields: 'comments,messages,messaging_postbacks',
          access_token: ctx.accessToken,
        }),
        { method: 'POST' },
      )
    },

    getPosts: async (ctx, opts = {}) => {
      const res = await graphRequest<{ data?: MediaItem[] }>(
        fetchImpl,
        withQuery(`${graph}/me/media`, {
          fields: 'id,caption,media_product_type,media_type,permalink,thumbnail_url,media_url,timestamp',
          limit: opts.limit ?? 25,
          access_token: ctx.accessToken,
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

    sendPrivateReply: async (ctx, commentId, message) => {
      const res = await post<{ message_id: string }>('/me/messages', ctx, { recipient: { comment_id: commentId }, message: messageBody(message) })
      return { id: res.message_id }
    },

    sendDirectMessage: async (ctx, recipientId, message) => {
      const res = await post<{ message_id: string }>('/me/messages', ctx, { recipient: { id: recipientId }, message: messageBody(message) })
      return { id: res.message_id }
    },

    checkFollowStatus: async (ctx, userId) => {
      try {
        const res = await graphRequest<{ is_user_follow_business?: boolean }>(
          fetchImpl,
          withQuery(`${graph}/${encodeURIComponent(userId)}`, { fields: 'is_user_follow_business', access_token: ctx.accessToken }),
        )
        if (res.is_user_follow_business === true) return 'following'
        if (res.is_user_follow_business === false) return 'not_following'
        return 'unknown'
      } catch {
        // Instagram only answers after the person has messaged the account (spec §10.4). Never guess.
        return 'unknown'
      }
    },

    verifyWebhook: ({ rawBody, headers }) => verifyHubSignature(appSecret, rawBody, headers.get('x-hub-signature-256')),
    normalizeWebhookEvent: (payload) => normalizeInstagramPayload('instagram', payload),
  }
}
