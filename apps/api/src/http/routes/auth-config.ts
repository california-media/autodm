import type { AuthConfig } from '@autodm/shared'
import { Hono } from 'hono'
import type { AppDeps, AppEnv } from '../types.ts'

export function authConfigRoutes(deps: AppDeps) {
  return new Hono<AppEnv>().get('/auth-config', (c) => {
    const body: AuthConfig = {
      google: Boolean(deps.env.GOOGLE_CLIENT_ID && deps.env.GOOGLE_CLIENT_SECRET),
      mockProvider: deps.env.ENABLE_MOCK_PROVIDER,
      devMailbox: deps.env.MAIL_DRIVER === 'dev',
    }
    return c.json(body)
  })
}
