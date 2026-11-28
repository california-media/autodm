import { serve } from '@hono/node-server'
import { ensureIndexes, getMongoClient } from '@autodm/core/db'
import { loadEnv } from '@autodm/core/env'
import { createLogger } from '@autodm/core/log'
import { InlineQueue } from '@autodm/core/queue'
import type { JobHandlers } from '@autodm/core/queue'
import { MongoMemoryReplSet } from 'mongodb-memory-server'
import { buildDeps } from '../../apps/api/src/deps.ts'
import { createApp } from '../../apps/api/src/http/app.ts'
import { buildJobHandlers } from '../../apps/api/src/jobs.ts'

/** End-to-end API: fresh in-memory MongoDB, dev mailer, practice Instagram. Never touches real services. */
const PORT = 8788
const replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } })

const env = loadEnv({
  STAGE: 'local',
  APP_ORIGIN: 'http://localhost:4173',
  API_ORIGIN: `http://localhost:${PORT}`,
  MONGODB_URI: replSet.getUri(),
  MONGODB_DB: 'autodm_e2e',
  BETTER_AUTH_SECRET: 'e2e-secret-e2e-secret-e2e-secret-e2e',
  TOKEN_ENCRYPTION_KEYS: `e2e:${Buffer.alloc(32, 5).toString('base64')}`,
  MAIL_DRIVER: 'dev',
  ENABLE_MOCK_PROVIDER: 'true',
  LOG_LEVEL: 'warn',
})
await ensureIndexes((await getMongoClient(env.MONGODB_URI)).db(env.MONGODB_DB))

const logger = createLogger({ level: env.LOG_LEVEL, bindings: { service: 'api-e2e' } })
let handlers: JobHandlers = {}
const queue = new InlineQueue(() => handlers, { logger })
const deps = await buildDeps(env, logger, queue)
handlers = buildJobHandlers({ data: deps.data, env, queue })
const app = createApp(deps)
const server = serve({ fetch: app.fetch, port: PORT }, () => logger.warn(`e2e API on http://localhost:${PORT}`))

const stop = async () => {
  server.close()
  await replSet.stop()
  process.exit(0)
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
