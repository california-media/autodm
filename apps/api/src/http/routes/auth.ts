import { Hono } from 'hono'
import type { AppDeps, AppEnv } from '../types.ts'

/** Better Auth handles everything under /api/auth (sign-up, sign-in, sessions, 2FA, workspaces). */
export function authRoutes(deps: AppDeps) {
  return new Hono<AppEnv>().on(['GET', 'POST'], '/*', (c) => deps.auth.handler(c.req.raw))
}
