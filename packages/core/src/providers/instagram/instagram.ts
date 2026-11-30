import type { Env } from '../../env.ts'
import { ValidationError } from '../../errors.ts'
import { INSTAGRAM_CAPABILITIES } from '../mock.ts'
import { verifyHubSignature } from '../signature.ts'
import type { OutboundMessage, ProviderContext, ProviderPost, SocialProvider } from '../types.ts'
import { graphRequest, withQuery } from './graph.ts'
import { normalizeInstagramPayload } from './normalize.ts'

/**
 * Permissions the Unified Login configuration must grant. They are chosen in the Meta dashboard's
 * configuration, not requested in the login URL.
 */
export const INSTAGRAM_SCOPES = ['instagram_basic', 'instagram_manage_comments', 'instagram_manage_messages']

type InstagramEnv = Pick<Env, 'META_APP_ID' | 'META_APP_SECRET' | 'META_GRAPH_VERSION' | 'META_LOGIN_CONFIG_ID'>

interface TokenResponse {
  access_token: string
  expires_in?: number
}

interface AssignedAccount {
  id?: string | number
  username?: string
  name?: string
  profile_picture_url?: string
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
 * Instagram API with Unified Login (Meta's recommended setup since 2026; see
 * docs/superpowers/plans/2026-11-30-unified-login.md):
 * - creators log in through Facebook Login for Business with AutoDM's configuration (Instagram or
 *   Facebook credentials; a business portfolio is needed, a Facebook Page isn't);
 * - the result is a business-integration system-user token that doesn't expire;
 * - every call goes to graph.facebook.com, addressed by the Instagram account id.
 * Implemented against Meta's documentation; live behaviour is verified during the first real test.
 */
export function createInstagramProvider(env: InstagramEnv, fetchImpl: typeof fetch = fetch): SocialProvider {
  const appId = env.META_APP_ID ?? ''
  const appSecret = env.META_APP_SECRET ?? ''
  const graph = `https://graph.facebook.com/${env.META_GRAPH_VERSION}`
  const expiresAt = (seconds: number | undefined) => (seconds ? new Date(Date.now() + seconds * 1000) : null)
  const account = (ctx: ProviderContext) => encodeURIComponent(ctx.providerAccountId)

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
      withQuery(`https://www.facebook.com/${env.META_GRAPH_VERSION}/dialog/oauth`, {
        client_id: appId,
        config_id: env.META_LOGIN_CONFIG_ID ?? '',
        redirect_uri: redirectUri,
        response_type: 'code',
        state,
      }),

    exchangeCode: async ({ code, redirectUri }) => {
      const token = await graphRequest<TokenResponse>(
        fetchImpl,
        withQuery(`${graph}/oauth/access_token`, { client_id: appId, client_secret: appSecret, code, redirect_uri: redirectUri }),
      )
      if (!token.access_token) throw new ValidationError('Meta did not return an access key', { reason: 'instagram_token' })
      // The token belongs to the client's business; it lists the Instagram accounts they chose to share.
      const assigned = await graphRequest<{ data?: AssignedAccount[] }>(
        fetchImpl,
        withQuery(`${graph}/me/assigned_instagram_accounts`, {
          fields: 'id,username,name,profile_picture_url',
          access_token: token.access_token,
        }),
      )
      const first = (assigned.data ?? []).find((a) => a.id !== undefined && a.id !== null && String(a.id) !== '')
      if (!first) {
        throw new ValidationError('No Instagram account was shared during login', { reason: 'instagram_no_account' })
      }
      const username = first.username ?? ''
      return {
        providerAccountId: String(first.id),
        username,
        displayName: first.name ?? username,
        avatarUrl: first.profile_picture_url ?? null,
        accessToken: token.access_token,
        tokenExpiresAt: expiresAt(token.expires_in),
        scopes: [...INSTAGRAM_SCOPES],
      }
    },

    // Unified Login tokens don't expire (the configuration's default), so there is nothing to renew.
    refreshAccessToken: async (accessToken) => ({ accessToken, tokenExpiresAt: null }),

    // There is no API to revoke a business integration: the client removes AutoDM in their Business
    // settings (Integrations → Connected apps). Disconnecting here deletes our copy of the key.
    revoke: async () => {},

    subscribeToWebhooks: async (ctx) => {
      await graphRequest(
        fetchImpl,
        withQuery(`${graph}/${account(ctx)}/subscribed_apps`, {
          subscribed_fields: 'comments,messages,messaging_postbacks',
          access_token: ctx.accessToken,
        }),
        { method: 'POST' },
      )
    },

    getPosts: async (ctx, opts = {}) => {
      const res = await graphRequest<{ data?: MediaItem[] }>(
        fetchImpl,
        withQuery(`${graph}/${account(ctx)}/media`, {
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
      const res = await post<{ message_id: string }>(`/${account(ctx)}/messages`, ctx, {
        recipient: { comment_id: commentId },
        message: messageBody(message),
      })
      return { id: res.message_id }
    },

    sendDirectMessage: async (ctx, recipientId, message) => {
      const res = await post<{ message_id: string }>(`/${account(ctx)}/messages`, ctx, { recipient: { id: recipientId }, message: messageBody(message) })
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

    // Unified Login webhooks arrive on the Meta app's Instagram object, signed with the Meta app secret.
    verifyWebhook: ({ rawBody, headers }) => verifyHubSignature(appSecret, rawBody, headers.get('x-hub-signature-256')),
    normalizeWebhookEvent: (payload) => normalizeInstagramPayload('instagram', payload),
  }
}
