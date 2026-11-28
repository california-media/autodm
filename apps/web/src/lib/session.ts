import { queryOptions } from '@tanstack/react-query'
import { authClient } from './auth-client.ts'

export interface SessionUser {
  id: string
  name: string
  email: string
  emailVerified: boolean
  twoFactorEnabled: boolean
}

export interface Session {
  user: SessionUser
}

/** Where to go after signing in. Only same-site paths; anything else falls back to /app. */
export function safeNext(next: unknown): string {
  if (typeof next !== 'string') return '/app'
  // Backslashes and control characters can trick URL parsers into a different host.
  const hasControl = [...next].some((ch) => ch.charCodeAt(0) < 0x20 || ch === '\\')
  if (!next.startsWith('/') || next.startsWith('//') || hasControl) return '/app'
  return next
}

export async function getSessionOrNull(): Promise<Session | null> {
  const { data } = await authClient.getSession()
  if (!data) return null
  const u = data.user as typeof data.user & { twoFactorEnabled?: boolean | null }
  return {
    user: {
      id: u.id,
      name: u.name,
      email: u.email,
      emailVerified: u.emailVerified,
      twoFactorEnabled: Boolean(u.twoFactorEnabled),
    },
  }
}

export const sessionQuery = queryOptions({
  queryKey: ['session'],
  queryFn: getSessionOrNull,
  staleTime: 60_000,
})
