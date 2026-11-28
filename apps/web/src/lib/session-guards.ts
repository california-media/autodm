import type { QueryClient } from '@tanstack/react-query'
import { redirect } from '@tanstack/react-router'
import { sessionQuery } from './session.ts'
import type { Session } from './session.ts'

/**
 * Route guard: signed-out visitors go to sign-in and come back afterwards.
 * Uses fetchQuery (not ensureQueryData) so a session invalidated by sign-in/out is re-checked
 * instead of trusting a stale cached value.
 */
export async function requireSession(ctx: { queryClient: QueryClient; location: { href: string } }): Promise<Session> {
  const session = await ctx.queryClient.fetchQuery(sessionQuery)
  if (!session) throw redirect({ to: '/sign-in', search: { next: ctx.location.href } })
  return session
}

/** Route guard for sign-in/sign-up pages: signed-in people skip them. */
export async function redirectIfSignedIn(ctx: { queryClient: QueryClient }): Promise<void> {
  const session = await ctx.queryClient.fetchQuery(sessionQuery)
  if (session) throw redirect({ href: '/app' })
}
