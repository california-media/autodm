import type { QueryClient } from '@tanstack/react-query'
import { redirect } from '@tanstack/react-router'
import { sessionQuery } from './session.ts'
import type { Session } from './session.ts'

/** Route guard: signed-out visitors go to sign-in and come back afterwards. */
export async function requireSession(ctx: { queryClient: QueryClient; location: { href: string } }): Promise<Session> {
  const session = await ctx.queryClient.ensureQueryData(sessionQuery)
  if (!session) throw redirect({ to: '/sign-in', search: { next: ctx.location.href } })
  return session
}

/** Route guard for sign-in/sign-up pages: signed-in people skip them. */
export async function redirectIfSignedIn(ctx: { queryClient: QueryClient }): Promise<void> {
  const session = await ctx.queryClient.ensureQueryData(sessionQuery)
  if (session) throw redirect({ href: '/app' })
}
