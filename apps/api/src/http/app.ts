import { Hono } from 'hono'
import { secureHeaders } from 'hono/secure-headers'
import { requireAppOrigin } from './middleware/app-origin.ts'
import { appCors } from './middleware/cors.ts'
import { requireJsonBody } from './middleware/json-body.ts'
import { onError, onNotFound } from './middleware/errors.ts'
import { originVerify } from './middleware/origin-verify.ts'
import { requestId } from './middleware/request-id.ts'
import { accountDetailRoutes } from './routes/account-detail.ts'
import { accountRoutes } from './routes/accounts.ts'
import { auditRoutes } from './routes/audit.ts'
import { automationRoutes } from './routes/automations.ts'
import { metaRoutes } from './routes/meta.ts'
import { practiceRoutes } from './routes/practice.ts'
import { webhookRoutes } from './routes/webhooks.ts'
import { authConfigRoutes } from './routes/auth-config.ts'
import { authRoutes } from './routes/auth.ts'
import { devMailboxRoutes } from './routes/dev-mailbox.ts'
import { healthRoutes } from './routes/health.ts'
import { spikeRoutes } from './routes/spike.ts'
import { workspaceRoutes } from './routes/workspaces.ts'
import type { AppDeps, AppEnv } from './types.ts'

export type { AppDeps, AppEnv } from './types.ts'

export function createApp(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>()

  app.use(requestId(deps.logger))
  app.use(originVerify(deps.env.ORIGIN_VERIFY_SECRET))
  app.use(secureHeaders())
  app.use(appCors(deps.env.APP_ORIGIN))
  app.use('/v1/*', requireAppOrigin(deps.env.APP_ORIGIN))
  app.use('/v1/*', requireJsonBody())

  app.route('/api/auth', authRoutes(deps))
  app.route('/v1', healthRoutes(deps))
  app.route('/v1', authConfigRoutes(deps))
  app.route('/v1', workspaceRoutes(deps))
  app.route('/v1', auditRoutes(deps))
  app.route('/v1', accountRoutes(deps))
  app.route('/v1', accountDetailRoutes(deps))
  app.route('/v1', automationRoutes(deps))
  app.route('/v1', practiceRoutes(deps))
  // Instagram Login callbacks are signed with the Instagram app secret; Unified Login's with the Meta app secret.
  const metaSecrets = [deps.env.META_APP_SECRET, deps.env.INSTAGRAM_APP_SECRET].filter((k): k is string => Boolean(k))
  if (metaSecrets.length) app.route('/meta', metaRoutes(deps, metaSecrets))
  app.route('/webhooks', webhookRoutes(deps))
  if (deps.env.MAIL_DRIVER === 'dev') app.route('/v1/dev', devMailboxRoutes(deps))
  if (deps.env.ENABLE_SPIKE_ROUTES) app.route('/v1/spike', spikeRoutes(deps))

  app.onError(onError)
  app.notFound(onNotFound)
  return app
}
