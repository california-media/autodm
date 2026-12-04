import type { Capability, ProviderId } from '@autodm/shared'
import type { ObjectId, TenantScope } from '../db/index.ts'
import type { NormalizedEvent } from './events.ts'

/** What a provider returns after a successful OAuth code exchange. */
export interface ConnectedIdentity {
  providerAccountId: string
  /** A second id some platforms use for the same account (Instagram: the app-scoped `id`). */
  providerScopedId?: string
  username: string
  displayName: string
  avatarUrl: string | null
  accessToken: string
  tokenExpiresAt: Date | null
  scopes: string[]
  /** Who the platform issued the access to (Unified Login: the business-integration system user). */
  tokenOwnerId?: string
  /** Which login issued the access, for platforms that offer more than one. */
  login?: LoginVia
}

/**
 * Which login a connection uses, for platforms that offer more than one (Instagram: `unified` is
 * Facebook Login for Business, `instagram` is Instagram Login). Omitted: the platform's setting decides.
 */
export type LoginVia = 'unified' | 'instagram'

export interface OAuthProvider {
  id: ProviderId
  name: string
  capabilities(): Capability[]
  authorizationUrl(opts: { state: string; redirectUri: string; via?: LoginVia }): string
  /** Every account the person shared during login (Unified Login lets them pick several). */
  exchangeCode(opts: { code: string; redirectUri: string; via?: LoginVia }): Promise<ConnectedIdentity[]>
  /** Stop the platform sending this account's events and drop our access, where the platform allows. */
  revoke(ctx: ProviderContext): Promise<void>
}

/** A connected account, decrypted, for one call. The practice account also needs where to record sends. */
export interface ProviderContext {
  providerAccountId: string
  accessToken: string
  scope?: TenantScope
  accountId?: ObjectId
}

export type OutboundButton = { type: 'url'; title: string; url: string } | { type: 'postback'; title: string; payload: string }

export interface OutboundMessage {
  text: string
  quickReplies?: { title: string; payload: string }[]
  /** Real buttons under the text (Instagram's button card): a link, or a tap that comes back as a postback. */
  buttons?: OutboundButton[]
}

export interface ProviderPost {
  providerPostId: string
  kind: 'reel' | 'post' | 'video' | 'story'
  caption: string | null
  thumbnailUrl: string | null
  permalink: string | null
  postedAt: Date
}

/**
 * Spec §9.1. Operations a platform can't do throw CapabilityError; nothing is faked.
 * `checkFollowStatus` answers `unknown` whenever the platform can't confirm (never a guess).
 */
export interface SocialProvider extends OAuthProvider {
  refreshAccessToken(accessToken: string): Promise<{ accessToken: string; tokenExpiresAt: Date | null }>
  subscribeToWebhooks(ctx: ProviderContext): Promise<void>
  getPosts(ctx: ProviderContext, opts?: { limit?: number }): Promise<ProviderPost[]>
  sendPublicCommentReply(ctx: ProviderContext, commentId: string, text: string): Promise<{ id: string }>
  sendPrivateReply(ctx: ProviderContext, commentId: string, message: OutboundMessage): Promise<{ id: string }>
  sendDirectMessage(ctx: ProviderContext, recipientId: string, message: OutboundMessage): Promise<{ id: string }>
  checkFollowStatus(ctx: ProviderContext, userId: string): Promise<'following' | 'not_following' | 'unknown'>
  /**
   * Read-only: does the platform currently let AutoDM message for this account? `false` only when the
   * platform says the account switched messages off; any other error is thrown, never guessed.
   */
  checkMessagingAccess(ctx: ProviderContext): Promise<boolean>
  /**
   * Comment check for platforms whose comment notifications may not arrive (e.g. Instagram before App
   * Review): recent comments on recent posts, newer than `since`, as comment events.
   */
  listRecentComments?(ctx: ProviderContext, opts: { since: Date; mediaLimit: number }): Promise<NormalizedEvent[]>
  /**
   * One person's messages to this account since `since` (a button tap shows as its title), read from
   * the conversation. For when the platform keeps taps but sends no message notifications. `threadId`
   * from an earlier call skips finding the conversation again (slow on Instagram).
   */
  listMessagesFrom?(
    ctx: ProviderContext,
    opts: { userId: string; username?: string; since: Date; threadId?: string },
  ): Promise<{ events: NormalizedEvent[]; threadId: string | null }>
  verifyWebhook(req: { rawBody: string; headers: Headers }): boolean
  normalizeWebhookEvent(payload: unknown): NormalizedEvent[]
}
