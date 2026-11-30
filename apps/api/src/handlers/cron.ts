import { SSMClient } from '@aws-sdk/client-ssm'
import { refreshExpiringTokens, resubscribeMissingWebhooks } from '@autodm/core/accounts'
import { expireWaitingRuns } from '@autodm/core/engine'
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
export const handler = async (): Promise<{
  tokens: { refreshed: number; expired: number; skipped: number }
  webhooks: { subscribed: number; failed: number }
  runs: { expired: number }
}> => {
  const deps = await getDeps()
  const tokens = await refreshExpiringTokens(deps)
  deps.logger.info(tokens, 'daily token renewal finished')
  const webhooks = await resubscribeMissingWebhooks(deps)
  deps.logger.info(webhooks, 'daily event sign-up retry finished')
  const runs = await expireWaitingRuns(deps.data)
  deps.logger.info(runs, 'expired runs that waited too long for a tap')
  return { tokens, webhooks, runs }
}
