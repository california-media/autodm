import { createHash } from 'node:crypto'
import type { Capability } from '@autodm/shared'
import type { TenantDoc } from '../db/index.ts'
import type { Env } from '../env.ts'
import { ValidationError } from '../errors.ts'
import { recordPracticeSend } from '../practice/outbox.ts'
import type { PracticeSendKind } from '../practice/outbox.ts'
import { randomToken } from '../security/random.ts'
import { normalizeInstagramPayload } from './instagram/normalize.ts'
import { hubSignature, verifyHubSignature } from './signature.ts'
import type { OutboundMessage, ProviderContext, ProviderPost, SocialProvider } from './types.ts'

/** What Instagram (Instagram Login) offers per spec §9.2; the practice account mirrors it. */
export const INSTAGRAM_CAPABILITIES: Capability[] = [
  'oauth',
  'list_posts',
  'comment_webhooks',
  'public_comment_reply',
  'private_reply',
  'dm_in_window',
  'dm_webhooks',
  'follow_status',
]

const CODE = /^mock_([a-z0-9._]{3,30})$/
const DAY_MS = 86_400_000

type MockEnv = Pick<Env, 'APP_ORIGIN' | 'BETTER_AUTH_SECRET'>

/** Practice webhooks are signed like Meta's, with a key derived from the auth secret (no extra setting). */
export function mockWebhookKey(env: Pick<Env, 'BETTER_AUTH_SECRET'>): Buffer {
  return createHash('sha256').update(`mock-webhook:${env.BETTER_AUTH_SECRET}`).digest()
}

export function signMockPayload(rawBody: string, env: Pick<Env, 'BETTER_AUTH_SECRET'>): string {
  return hubSignature(mockWebhookKey(env), rawBody)
}

const SAMPLE_POSTS: { id: string; kind: ProviderPost['kind']; caption: string; daysAgo: number }[] = [
  { id: 'mock_post_1', kind: 'reel', caption: 'New cupcake flavours 🧁', daysAgo: 1 },
  { id: 'mock_post_2', kind: 'post', caption: 'Weekend opening hours', daysAgo: 3 },
  { id: 'mock_post_3', kind: 'reel', caption: 'Behind the scenes at the bakery', daysAgo: 6 },
]

/**
 * Practice Instagram account for development and demos. Same OAuth and webhook shapes as the real
 * thing, but nothing talks to Instagram: "sent" replies land in the workspace's practice outbox.
 * Never enabled in production.
 */
export function createMockProvider(env: MockEnv): SocialProvider {
  const record = async (ctx: ProviderContext, kind: PracticeSendKind, to: string, message: OutboundMessage) => {
    if (!ctx.scope || !ctx.accountId) throw new Error('Practice sends need the workspace scope and account id')
    const id = await recordPracticeSend(ctx.scope, ctx.accountId, { kind, to, message })
    return { id: `mock_out_${id.toHexString()}` }
  }

  return {
    id: 'mock',
    name: 'Test Instagram (practice account)',
    capabilities: () => [...INSTAGRAM_CAPABILITIES],
    authorizationUrl: ({ state, redirectUri }) => {
      const url = new URL('/oauth/mock', env.APP_ORIGIN)
      url.searchParams.set('state', state)
      url.searchParams.set('redirect_uri', redirectUri)
      return url.toString()
    },
    // `mock_a,b` shares several practice accounts at once, like ticking several on Meta's screen.
    exchangeCode: async ({ code }) => {
      const usernames = code.startsWith('mock_') ? code.slice(5).split(',') : []
      if (usernames.length === 0 || usernames.some((u) => !CODE.test(`mock_${u}`))) throw new ValidationError('That practice code is not valid')
      return usernames.map((username) => ({
        providerAccountId: `mock:${username}`,
        username,
        displayName: username,
        avatarUrl: null,
        accessToken: randomToken(),
        tokenExpiresAt: new Date(Date.now() + 60 * DAY_MS),
        scopes: ['instagram_basic', 'instagram_manage_comments', 'instagram_manage_messages'],
      }))
    },
    revoke: async () => {},
    refreshAccessToken: async () => ({ accessToken: randomToken(), tokenExpiresAt: new Date(Date.now() + 60 * DAY_MS) }),
    subscribeToWebhooks: async () => {},
    getPosts: async (_ctx, opts = {}) => {
      const now = Date.now()
      return SAMPLE_POSTS.slice(0, opts.limit ?? SAMPLE_POSTS.length).map((p) => ({
        providerPostId: p.id,
        kind: p.kind,
        caption: p.caption,
        thumbnailUrl: null,
        permalink: null,
        postedAt: new Date(now - p.daysAgo * DAY_MS),
      }))
    },
    sendPublicCommentReply: (ctx, commentId, text) => record(ctx, 'public_reply', commentId, { text }),
    sendPrivateReply: (ctx, commentId, message) => record(ctx, 'private_reply', commentId, message),
    sendDirectMessage: (ctx, recipientId, message) => record(ctx, 'dm', recipientId, message),
    // Practice rule: "Follow, then tap" marks the contact as following; otherwise the username decides
    // (…_follower / …_nonfollower), and any other name is "can't tell", like Instagram without consent.
    checkFollowStatus: async (ctx, userId) => {
      if (ctx.scope && ctx.accountId) {
        const contact = await ctx.scope
          .collection<TenantDoc & { practiceFollowing?: boolean }>('contacts')
          .findOne({ accountId: ctx.accountId, providerUserId: userId }, { projection: { practiceFollowing: 1 } })
        if (typeof contact?.practiceFollowing === 'boolean') return contact.practiceFollowing ? 'following' : 'not_following'
      }
      return userId.endsWith('_nonfollower') ? 'not_following' : userId.endsWith('_follower') ? 'following' : 'unknown'
    },
    // Practice accounts can always "message".
    checkMessagingAccess: async () => true,
    verifyWebhook: ({ rawBody, headers }) => verifyHubSignature(mockWebhookKey(env), rawBody, headers.get('x-hub-signature-256')),
    normalizeWebhookEvent: (payload) => normalizeInstagramPayload('mock', payload),
  }
}
