import type { AccountHealth } from '@autodm/shared'
import type { SocialAccountDoc } from './service.ts'

const RECENT_MS = 30 * 86_400_000

/**
 * Is this account actually receiving comments? A connected account can still be silent (the Meta app
 * isn't Live, the comments field isn't ticked, the commenter isn't a tester), so the page never shows
 * a plain tick without evidence: a recent comment.
 */
export function accountHealth(
  account: Pick<SocialAccountDoc, 'status' | 'webhookSubscribed' | 'lastError' | 'tokenExpiresAt' | 'messagesBlockedAt'>,
  lastCommentAt: Date | null,
  now = new Date(),
  /** Failed messages AutoDM will send once messages work again. */
  missedMessages = 0,
): AccountHealth {
  const signup = account.webhookSubscribed === true ? 'ok' : account.webhookSubscribed === false ? 'failed' : 'unknown'
  const problem =
    account.status === 'expired' || account.status === 'revoked'
      ? 'access_expired'
      : account.status === 'error' || signup === 'failed'
        ? (account.lastError ?? 'signup_failed')
        : null
  const recent = lastCommentAt !== null && now.getTime() - lastCommentAt.getTime() <= RECENT_MS
  return {
    receiving: problem ? 'problem' : recent ? 'yes' : 'not_yet',
    signup,
    problem,
    lastCommentAt: lastCommentAt?.toISOString() ?? null,
    accessExpiresAt: account.tokenExpiresAt?.toISOString() ?? null,
    messagesBlocked: account.messagesBlockedAt !== undefined,
    missedMessages,
  }
}
