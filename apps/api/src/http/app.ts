import { Hono } from 'hono'
import { secureHeaders } from 'hono/secure-headers'
import { requireAppOrigin } from './middleware/app-origin.ts'
import { appCors } from './middleware/cors.ts'
import { requireJsonBody } from './middleware/json-body.ts'
import { onError, onNotFound } from './middleware/errors.ts'
import { originVerify } from './middleware/origin-verify.ts'
import { requestId } from './middleware/request-id.ts'
import { healthRoutes } from './routes/health.ts'
import { spikeRoutes } from './routes/spike.ts'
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

  app.route('/v1', healthRoutes(deps))
  if (deps.env.ENABLE_SPIKE_ROUTES) app.route('/v1/spike', spikeRoutes(deps))

  app.onError(onError)
  app.notFound(onNotFound)
  return app
}
