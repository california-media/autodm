import type { PracticeComment } from '@autodm/shared'
import type { SocialAccountDoc } from '../accounts/service.ts'
import type { Env } from '../env.ts'
import { signMockPayload } from '../providers/mock.ts'
import { randomToken } from '../security/random.ts'

/**
 * A practice comment, shaped and signed exactly like an Instagram webhook, so it goes through the
 * same ingestion and processing as a real one. The commenter's id is derived from the username.
 */
export function buildPracticeCommentWebhook(
  env: Pick<Env, 'BETTER_AUTH_SECRET'>,
  account: Pick<SocialAccountDoc, 'providerAccountId'>,
  input: Omit<PracticeComment, 'accountId'>,
  now = new Date(),
): { rawBody: string; headers: Headers } {
  const rawBody = JSON.stringify({
    object: 'instagram',
    entry: [
      {
        id: account.providerAccountId,
        time: Math.floor(now.getTime() / 1000),
        changes: [
          {
            field: 'comments',
            value: {
              from: { id: `practice_${input.username}`, username: input.username },
              media: { id: input.postId },
              id: `practice_c_${randomToken(9)}`,
              text: input.text,
            },
          },
        ],
      },
    ],
  })
  return { rawBody, headers: new Headers({ 'x-hub-signature-256': signMockPayload(rawBody, env) }) }
}

/**
 * A practice direct message or button tap from `username`, shaped and signed like Instagram's
 * messaging webhook. A tap is a message carrying the quick reply's payload, as Instagram sends it.
 */
export function buildPracticeMessageWebhook(
  env: Pick<Env, 'BETTER_AUTH_SECRET'>,
  account: Pick<SocialAccountDoc, 'providerAccountId'>,
  input: { username: string; text: string; payload?: string },
  now = new Date(),
): { rawBody: string; headers: Headers } {
  const rawBody = JSON.stringify({
    object: 'instagram',
    entry: [
      {
        id: account.providerAccountId,
        time: Math.floor(now.getTime() / 1000),
        messaging: [
          {
            sender: { id: `practice_${input.username}` },
            recipient: { id: account.providerAccountId },
            timestamp: now.getTime(),
            message: {
              mid: `practice_m_${randomToken(9)}`,
              text: input.text,
              ...(input.payload ? { quick_reply: { payload: input.payload } } : {}),
            },
          },
        ],
      },
    ],
  })
  return { rawBody, headers: new Headers({ 'x-hub-signature-256': signMockPayload(rawBody, env) }) }
}
