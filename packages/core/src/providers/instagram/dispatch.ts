import type { Env } from '../../env.ts'
import { NotFoundError, ProviderError } from '../../errors.ts'
import type { LoginVia, ProviderContext, SocialProvider } from '../types.ts'
import { createInstagramProvider } from './instagram.ts'
import { createInstagramLoginProvider } from './instagram-login.ts'

type InstagramEnv = Pick<
  Env,
  'META_APP_ID' | 'META_APP_SECRET' | 'META_GRAPH_VERSION' | 'META_LOGIN_CONFIG_ID' | 'INSTAGRAM_APP_ID' | 'INSTAGRAM_APP_SECRET' | 'INSTAGRAM_LOGIN'
>

export const unifiedLoginReady = (env: Partial<InstagramEnv>) => Boolean(env.META_APP_ID && env.META_APP_SECRET && env.META_LOGIN_CONFIG_ID)
export const instagramLoginReady = (env: Partial<InstagramEnv>) => Boolean(env.INSTAGRAM_APP_ID && env.INSTAGRAM_APP_SECRET)

/** Instagram Login keys start with "IG" (IGAA…, IGQV…); Unified Login's system-user keys with "EAA". */
export const isInstagramLoginKey = (accessToken: string) => accessToken.startsWith('IG')

/**
 * One Instagram, two logins. Each connected account keeps using the login it was connected with (told
 * apart by its key), so switching `INSTAGRAM_LOGIN` only changes how new connections log in.
 */
export function createInstagram(env: InstagramEnv, fetchImpl: typeof fetch = fetch): SocialProvider {
  const unified = unifiedLoginReady(env) ? createInstagramProvider(env, fetchImpl) : null
  const instagram = instagramLoginReady(env) ? createInstagramLoginProvider(env, fetchImpl) : null
  const either = unified ?? instagram
  if (!either) throw new NotFoundError('That platform is not available yet')

  const forLogin = (via: LoginVia | undefined): SocialProvider => {
    const provider = (via ?? env.INSTAGRAM_LOGIN) === 'instagram' ? instagram : unified
    if (!provider) throw new NotFoundError('That Instagram login is not set up')
    return provider
  }
  // A settings problem on our side, not a dead key: retryable, so the account is never marked "Needs
  // reconnecting" for it, and restoring the setting makes it work again without reconnecting.
  const forKey = (accessToken: string): SocialProvider => {
    const provider = isInstagramLoginKey(accessToken) ? instagram : unified
    if (!provider) throw new ProviderError("This account was connected with an Instagram login that isn't set up any more", 'login_not_configured', true)
    return provider
  }
  const byKey = (ctx: ProviderContext) => forKey(ctx.accessToken)
  // Every call below is async, so a missing login arrives as a rejected promise like any platform error.

  return {
    id: 'instagram',
    name: 'Instagram',
    capabilities: () => either.capabilities(),
    authorizationUrl: (opts) => forLogin(opts.via).authorizationUrl(opts),
    exchangeCode: async (opts) => forLogin(opts.via).exchangeCode(opts),
    refreshAccessToken: async (accessToken) => forKey(accessToken).refreshAccessToken(accessToken),
    revoke: async (ctx) => byKey(ctx).revoke(ctx),
    subscribeToWebhooks: async (ctx) => byKey(ctx).subscribeToWebhooks(ctx),
    getPosts: async (ctx, opts) => byKey(ctx).getPosts(ctx, opts),
    sendPublicCommentReply: async (ctx, commentId, text) => byKey(ctx).sendPublicCommentReply(ctx, commentId, text),
    sendPrivateReply: async (ctx, commentId, message) => byKey(ctx).sendPrivateReply(ctx, commentId, message),
    sendDirectMessage: async (ctx, recipientId, message) => byKey(ctx).sendDirectMessage(ctx, recipientId, message),
    checkFollowStatus: async (ctx, userId) => byKey(ctx).checkFollowStatus(ctx, userId),
    checkMessagingAccess: async (ctx) => byKey(ctx).checkMessagingAccess(ctx),
    listRecentComments: async (ctx, opts) => (await byKey(ctx).listRecentComments?.(ctx, opts)) ?? [],
    listMessagesFrom: async (ctx, opts) => (await byKey(ctx).listMessagesFrom?.(ctx, opts)) ?? { events: [], threadId: null },
    // Notifications carry no key: accept any signature either login makes.
    verifyWebhook: (req) => Boolean(unified?.verifyWebhook(req)) || Boolean(instagram?.verifyWebhook(req)),
    normalizeWebhookEvent: (payload) => either.normalizeWebhookEvent(payload),
  }
}
