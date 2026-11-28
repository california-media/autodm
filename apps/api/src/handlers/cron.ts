import { SSMClient } from '@aws-sdk/client-ssm'
import { refreshExpiringTokens } from '@autodm/core/accounts'
import { createDataAccess } from '@autodm/core/data'
import { getDb } from '@autodm/core/db'
import { createLogger } from '@autodm/core/log'
import { parseKeyring } from '@autodm/core/security'
import { loadLambdaEnv, memoizeAsync } from '../bootstrap.ts'

const getDeps = memoizeAsync(async () => {
  const env = await loadLambdaEnv({ base: process.env, prefix: process.env.SSM_PARAMETER_PREFIX, ssm: new SSMClient({}) })
  const logger = createLogger({ level: env.LOG_LEVEL, bindings: { service: 'cron', stage: env.STAGE } })
  const data = await createDataAccess(() => getDb(env))
  return { env, logger, data, keyring: parseKeyring(env.TOKEN_ENCRYPTION_KEYS) }
})

/** Daily maintenance (EventBridge). Phase 4 adds scheduled automation work here. */
export const handler = async (): Promise<{ refreshed: number; expired: number; skipped: number }> => {
  const deps = await getDeps()
  const result = await refreshExpiringTokens(deps)
  deps.logger.info(result, 'daily token renewal finished')
  return result
}
