import { createHmac } from 'node:crypto'
import type { Env } from '../../env.ts'
import { ProviderError, ValidationError } from '../../errors.ts'
import { INSTAGRAM_CAPABILITIES } from '../mock.ts'
import { verifyHubSignature } from '../signature.ts'
import type { NormalizedEvent } from '../events.ts'
import type { ConnectedIdentity, OutboundMessage, ProviderContext, ProviderPost, SocialProvider } from '../types.ts'
import { graphRequest, recentAppUsagePct, withQuery } from './graph.ts'
import { normalizeInstagramPayload } from './normalize.ts'

/**
 * Permissions the Unified Login configuration must grant. They are chosen in the Meta dashboard's
 * configuration, not requested in the login URL.
 */
export const INSTAGRAM_SCOPES = ['instagram_basic', 'instagram_manage_comments', 'instagram_manage_messages']

type InstagramEnv = Pick<Env, 'META_APP_ID' | 'META_APP_SECRET' | 'META_GRAPH_VERSION' | 'META_LOGIN_CONFIG_ID'> & Partial<Pick<Env, 'INSTAGRAM_APP_SECRET'>>

interface TokenResponse {
  access_token: string
  expires_in?: number
}

interface AssignedAccount {
  id?: string | number
  username?: string
}

interface Profile {
  name?: string
  profile_picture_url?: string
}

interface CommentItem {
  id: string
  text?: string
  timestamp?: string
  from?: { id?: string; username?: string }
}

interface ConversationItem {
  id?: string
  participants?: { data?: { id?: string; username?: string }[] }
}

interface ThreadMessage {
  id: string
  message?: string
  from?: { id?: string; username?: string }
  created_time?: string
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
  // Instagram's button card: text plus up to 3 buttons (a link opens a page; a postback comes back to us).
  if (message.buttons?.length) {
    return {
      attachment: {
        type: 'template',
        payload: {
          template_type: 'button',
          text: message.text,
          buttons: message.buttons.map((b) =>
            b.type === 'url' ? { type: 'web_url', url: b.url, title: b.title } : { type: 'postback', title: b.title, payload: b.payload },
          ),
        },
      },
    }
  }
  return {
    text: message.text,
    ...(message.quickReplies?.length
      ? { quick_replies: message.quickReplies.map((q) => ({ content_type: 'text', title: q.title, payload: q.payload })) }
      : {}),
  }
}

/** The same message without a card: link buttons go in the text, the tap becomes a quick reply. */
function plainVersion(message: OutboundMessage): OutboundMessage {
  const buttons = message.buttons ?? []
  const links = buttons.flatMap((b) => (b.type === 'url' ? [`${b.title}: ${b.url}`] : []))
  const taps = buttons.flatMap((b) => (b.type === 'postback' ? [{ title: b.title, payload: b.payload }] : []))
  return { text: [message.text, ...links].join('\n\n'), ...(taps.length ? { quickReplies: taps } : {}) }
}

/**
 * Meta's docs show only text in a private reply. If Instagram refuses the button card with a generic
 * error, send the plain version instead of losing the message. Refusals about the person, the account,
 * access or limits are real answers: they're passed on unchanged.
 */
function cardRefused(err: unknown): boolean {
  return err instanceof ProviderError && !err.retryable && /^(graph|http)_/.test(err.providerCode)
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
/**
 * Background reads (comment and tap checks) stop at this share of the app's hourly Meta allowance, which
 * VOYCELL's other features share; sends keep the rest. Meta refuses everything at 100%.
 */
const BACKGROUND_USAGE_CEILING = 70

function assertRoomForBackgroundReads(): void {
  if (recentAppUsagePct() >= BACKGROUND_USAGE_CEILING) {
    throw new ProviderError('The Meta app is near its hourly request limit; background checks wait', 'rate_limited', true)
  }
}

export function createInstagramProvider(env: InstagramEnv, fetchImpl: typeof fetch = fetch): SocialProvider {
  const appId = env.META_APP_ID ?? ''
  const appSecret = env.META_APP_SECRET ?? ''
  const graph = `https://graph.facebook.com/${env.META_GRAPH_VERSION}`
  const expiresAt = (seconds: number | undefined) => (seconds ? new Date(Date.now() + seconds * 1000) : null)
  const account = (ctx: ProviderContext) => encodeURIComponent(ctx.providerAccountId)
  // appsecret_proof on every call: required when the Meta app has "Require app secret" on, harmless otherwise.
  const auth = (accessToken: string) => ({
    access_token: accessToken,
    appsecret_proof: createHmac('sha256', appSecret).update(accessToken).digest('hex'),
  })

  const post = <T>(path: string, ctx: ProviderContext, body: Record<string, unknown>, form = false) =>
    graphRequest<T>(fetchImpl, withQuery(`${graph}${path}`, auth(ctx.accessToken)), {
      method: 'POST',
      headers: { 'content-type': form ? 'application/x-www-form-urlencoded' : 'application/json' },
      body: form ? formEncode(body) : JSON.stringify(body),
    })

  const sendMessage = async (ctx: ProviderContext, recipient: Record<string, string>, message: OutboundMessage) => {
    const send = (m: OutboundMessage) => post<{ message_id: string }>(`/${account(ctx)}/messages`, ctx, { recipient, message: messageBody(m) })
    try {
      return { id: (await send(message)).message_id }
    } catch (err) {
      if (!message.buttons?.length || !cardRefused(err)) throw err
      return { id: (await send(plainVersion(message))).message_id }
    }
  }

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
        // Meta's dashboard adds this to the configuration's login URL: return a code, not a token.
        override_default_response_type: 'true',
        state,
      }),

    exchangeCode: async ({ code, redirectUri }) => {
      const token = await graphRequest<TokenResponse>(
        fetchImpl,
        withQuery(`${graph}/oauth/access_token`, { client_id: appId, client_secret: appSecret, code, redirect_uri: redirectUri }),
      )
      if (!token.access_token) throw new ValidationError('Meta did not return an access key', { reason: 'instagram_token' })
      const key = auth(token.access_token)
      // The token belongs to the client's business; it lists the Instagram accounts they chose to share.
      const assigned = await graphRequest<{ data?: AssignedAccount[] }>(
        fetchImpl,
        withQuery(`${graph}/me/assigned_instagram_accounts`, { fields: 'id,username', ...key }),
      )
      const accounts = (assigned.data ?? []).filter((a) => a.id !== undefined && a.id !== null && String(a.id) !== '')
      if (accounts.length === 0) {
        throw new ValidationError('No Instagram account was shared during login', { reason: 'instagram_no_account' })
      }
      // Who the access was issued to, so Meta's deauthorize / deletion requests can find these accounts.
      const owner = await graphRequest<{ id?: string }>(fetchImpl, withQuery(`${graph}/me`, { fields: 'id', ...key })).catch(() => ({ id: undefined }))
      const identities: ConnectedIdentity[] = []
      for (const a of accounts) {
        const id = String(a.id)
        const username = a.username ?? ''
        // Name and picture are nice to have: a refused lookup still connects the account.
        const profile = await graphRequest<Profile>(
          fetchImpl,
          withQuery(`${graph}/${encodeURIComponent(id)}`, { fields: 'name,profile_picture_url', ...key }),
        ).catch((): Profile => ({}))
        identities.push({
          providerAccountId: id,
          username,
          displayName: profile.name ?? username,
          avatarUrl: profile.profile_picture_url ?? null,
          accessToken: token.access_token,
          tokenExpiresAt: expiresAt(token.expires_in),
          scopes: [...INSTAGRAM_SCOPES],
          ...(owner.id ? { tokenOwnerId: String(owner.id) } : {}),
        })
      }
      return identities
    },

    // The configuration issues access that never expires and offers no renewal for it. If a
    // configuration was set to expire by mistake, don't pretend to renew: retry later (the account
    // keeps working until Meta refuses the key, then the page asks to reconnect).
    refreshAccessToken: async () => {
      throw new ProviderError('Unified Login access cannot be renewed; set the login configuration to never expire', 'token_not_renewable', true)
    },

    // Stop this account's events reaching AutoDM. Removing the integration itself happens in the
    // client's Business settings (Integrations → Connected apps); there is no API for it.
    revoke: async (ctx) => {
      await graphRequest(fetchImpl, withQuery(`${graph}/${account(ctx)}/subscribed_apps`, auth(ctx.accessToken)), { method: 'DELETE' })
    },

    subscribeToWebhooks: async (ctx) => {
      await graphRequest(
        fetchImpl,
        withQuery(`${graph}/${account(ctx)}/subscribed_apps`, {
          subscribed_fields: 'comments,messages,messaging_postbacks',
          ...auth(ctx.accessToken),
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

    // Meta answers (#200) "disabled access to Instagram Direct Messaging" here too while "Allow access to
    // messages" is off, so one read tells whether a send would be refused, without messaging anyone.
    checkMessagingAccess: async (ctx) => {
      try {
        await graphRequest<unknown>(
          fetchImpl,
          withQuery(`${graph}/${account(ctx)}/conversations`, { platform: 'instagram', limit: 1, fields: 'id', ...auth(ctx.accessToken) }),
        )
        return true
      } catch (err) {
        if (err instanceof ProviderError && err.providerCode === 'messages_access_off') return false
        throw err
      }
    },

    listRecentComments: async (ctx, { since, mediaLimit }) => {
      assertRoomForBackgroundReads()
      const media = await graphRequest<{ data?: { id: string }[] }>(
        fetchImpl,
        withQuery(`${graph}/${account(ctx)}/media`, { fields: 'id', limit: mediaLimit, ...auth(ctx.accessToken) }),
      )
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

    // Meta keeps every tap and reply in the conversation even when it sends no notification for it.
    // Conversation reads are slow (loading every thread's messages took ~10 s; one thread ~1.6 s), and
    // `user_id` is ignored here, so find the thread from participants once and then read only it.
    listMessagesFrom: async (ctx, { userId, username, since, threadId }) => {
      assertRoomForBackgroundReads()
      const readThread = (id: string) =>
        graphRequest<{ data?: ThreadMessage[] }>(
          fetchImpl,
          withQuery(`${graph}/${encodeURIComponent(id)}/messages`, { fields: 'id,message,from,created_time', limit: 10, ...auth(ctx.accessToken) }),
        )
      const findThread = async (): Promise<string | null> => {
        const res = await graphRequest<{ data?: ConversationItem[] }>(
          fetchImpl,
          withQuery(`${graph}/${account(ctx)}/conversations`, { platform: 'instagram', fields: 'participants', limit: 50, ...auth(ctx.accessToken) }),
        )
        const threads = res.data ?? []
        const has = (t: ConversationItem, match: (p: { id?: string; username?: string }) => boolean) => (t.participants?.data ?? []).some(match)
        // The id from a comment may differ from the person's messaging id: fall back to the username.
        const found = threads.find((t) => has(t, (p) => p.id === userId)) ?? (username ? threads.find((t) => has(t, (p) => p.username === username)) : undefined)
        return found?.id ?? null
      }

      let thread = threadId ?? null
      let res: { data?: ThreadMessage[] } | null = null
      if (thread) {
        try {
          res = await readThread(thread)
        } catch (err) {
          if (err instanceof ProviderError && err.retryable) throw err
          thread = null // gone or not readable any more: find it again
        }
      }
      if (!res) {
        thread = await findThread()
        if (!thread) return { events: [], threadId: null }
        res = await readThread(thread)
      }

      const events: NormalizedEvent[] = []
      for (const m of res.data ?? []) {
        const at = m.created_time ? new Date(m.created_time) : null
        if (!at || at < since || !m.from?.id || m.from.id === ctx.providerAccountId) continue
        events.push({
          provider: 'instagram',
          accountProviderId: ctx.providerAccountId,
          // Same kind and id a postback notification would get, so a late notification is a duplicate.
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

    // Unified Login webhooks arrive on the Meta app's Instagram object, signed with the Meta app secret. A
    // webhook set up on the "API setup with Instagram login" tab may be signed with the Instagram app secret.
    verifyWebhook: ({ rawBody, headers }) => {
      const signature = headers.get('x-hub-signature-256')
      return [appSecret, env.INSTAGRAM_APP_SECRET].some((key) => Boolean(key) && verifyHubSignature(key as string, rawBody, signature))
    },
    normalizeWebhookEvent: (payload) => normalizeInstagramPayload('instagram', payload),
  }
}
