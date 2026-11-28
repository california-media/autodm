import type { Auth } from '@autodm/core/auth'
import { UnauthorizedError } from '@autodm/core/errors'
import { createMiddleware } from 'hono/factory'
import type { AppEnv } from '../types.ts'

/** Requires a signed-in user (Better Auth session cookie). Sets `user` and `sessionId`. */
export const requireUser = (auth: Auth) =>
  createMiddleware<AppEnv>(async (c, next) => {
    const session = await auth.api.getSession({ headers: c.req.raw.headers })
    if (!session) throw new UnauthorizedError()
    c.set('user', { id: session.user.id, name: session.user.name, email: session.user.email })
    c.set('sessionId', session.session.id)
    await next()
  })
