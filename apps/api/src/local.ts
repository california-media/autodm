import { serve } from '@hono/node-server'
import { closeMongo } from '@autodm/core/db'
import { loadEnv } from '@autodm/core/env'
import { createLogger } from '@autodm/core/log'
import { InlineQueue } from '@autodm/core/queue'
import type { JobHandlers } from '@autodm/core/queue'
import { buildDeps } from './deps.ts'
import { createApp } from './http/app.ts'
import { buildJobHandlers } from './jobs.ts'

const PORT = Number(process.env.PORT ?? 8787)

const env = loadEnv(process.env)
const logger = createLogger({ level: env.LOG_LEVEL, bindings: { service: 'api-local' } })
if (env.QUEUE_DRIVER !== 'inline') logger.warn('local server always uses the inline queue')

let handlers: JobHandlers = {}
const queue = new InlineQueue(() => handlers, { logger })
const deps = await buildDeps(env, logger, queue)
handlers = buildJobHandlers({ data: deps.data, env, queue })
const app = createApp(deps)

const server = serve({ fetch: app.fetch, port: PORT }, () => logger.info(`API listening on http://localhost:${PORT}`))

const shutdown = async () => {
  server.close()
  await closeMongo()
  process.exit(0)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
