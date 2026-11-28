import { loadEnv } from '../env.ts'
import { createLogger } from '../log.ts'
import { closeMongo, getDb } from './client.ts'
import { ensureIndexes } from './indexes.ts'

const env = loadEnv(process.env)
const logger = createLogger({ level: env.LOG_LEVEL, bindings: { script: 'ensure-indexes' } })
try {
  const names = await ensureIndexes(await getDb(env))
  logger.info({ indexes: names }, 'indexes ensured')
} finally {
  await closeMongo()
}
