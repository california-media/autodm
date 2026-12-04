import { SQSClient } from '@aws-sdk/client-sqs'
import { SSMClient } from '@aws-sdk/client-ssm'
import { refreshExpiringTokens, resubscribeMissingWebhooks } from '@autodm/core/accounts'
import { expireWaitingRuns } from '@autodm/core/engine'
import { createDataAccess } from '@autodm/core/data'
import { getDb } from '@autodm/core/db'
import { pollComments, pollTaps } from '@autodm/core/events'
import { createLogger } from '@autodm/core/log'
import { SqsQueue } from '@autodm/core/queue/sqs'
import { parseKeyring } from '@autodm/core/security'
import { loadLambdaEnv, memoizeAsync } from '../bootstrap.ts'

const getDeps = memoizeAsync(async () => {
  const env = await loadLambdaEnv({ base: process.env, prefix: process.env.SSM_PARAMETER_PREFIX, ssm: new SSMClient({}) })
  const logger = createLogger({ level: env.LOG_LEVEL, bindings: { service: 'cron', stage: env.STAGE } })
  const data = await createDataAccess(() => getDb(env))
  if (!env.SQS_QUEUE_URL) throw new Error('SQS_QUEUE_URL must be set for the cron Lambda')
  const queue = new SqsQueue({ client: new SQSClient({}), queueUrl: env.SQS_QUEUE_URL })
  return { env, logger, data, queue, keyring: parseKeyring(env.TOKEN_ENCRYPTION_KEYS) }
})

/** What EventBridge sends: the every-minute rule adds `{ task: 'comments' }`; the daily rule sends its own event. */
export type CronEvent = { task?: unknown } & Record<string, unknown>

/** The every-minute timer runs the comment check; anything else is the daily maintenance. */
export function runCron<D, C>(event: CronEvent | null | undefined, tasks: { daily: () => Promise<D>; comments: () => Promise<C> }): Promise<D | C> {
  return event?.task === 'comments' ? tasks.comments() : tasks.daily()
}

/**
 * Every minute: new comments from connected accounts with an automation on, then button taps from people
 * a run waits on. Both cover notifications Meta doesn't send; each tap or comment is handled once.
 */
async function commentCheck(): Promise<{ accounts: number; comments: number; people: number; taps: number }> {
  const deps = await getDeps()
  const result = await pollComments(deps)
  if (result.comments > 0) deps.logger.info(result, 'comment check found new comments')
  const taps = await pollTaps(deps)
  return { ...result, ...taps }
}

/** Daily maintenance (EventBridge). */
async function dailyMaintenance(): Promise<{
  tokens: { refreshed: number; expired: number; skipped: number }
  webhooks: { subscribed: number; failed: number }
  runs: { expired: number }
}> {
  const deps = await getDeps()
  const tokens = await refreshExpiringTokens(deps)
  deps.logger.info(tokens, 'daily token renewal finished')
  const webhooks = await resubscribeMissingWebhooks(deps)
  deps.logger.info(webhooks, 'daily event sign-up retry finished')
  const runs = await expireWaitingRuns(deps.data)
  deps.logger.info(runs, 'expired runs that waited too long for a tap')
  return { tokens, webhooks, runs }
}

export const handler = async (event?: CronEvent) => runCron(event, { daily: dailyMaintenance, comments: commentCheck })
