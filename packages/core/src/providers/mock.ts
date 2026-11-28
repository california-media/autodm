import type { Capability } from '@autodm/shared'
import type { Env } from '../env.ts'
import { ValidationError } from '../errors.ts'
import { randomToken } from '../security/random.ts'
import type { OAuthProvider } from './types.ts'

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
const SIXTY_DAYS_MS = 60 * 86_400_000

/**
 * Practice Instagram account for development and demos. Same OAuth shape as the real thing
 * (consent page → code → exchange), but nothing talks to Instagram. Never enabled in production.
 */
export function createMockProvider(env: Pick<Env, 'APP_ORIGIN'>): OAuthProvider {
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
    exchangeCode: async ({ code }) => {
      const username = CODE.exec(code)?.[1]
      if (!username) throw new ValidationError('That practice code is not valid')
      return {
        providerAccountId: `mock:${username}`,
        username,
        displayName: username,
        avatarUrl: null,
        accessToken: randomToken(),
        tokenExpiresAt: new Date(Date.now() + SIXTY_DAYS_MS),
        scopes: ['instagram_business_basic', 'instagram_business_manage_comments', 'instagram_business_manage_messages'],
      }
    },
    revoke: async () => {},
  }
}
