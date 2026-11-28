import { SSMClient } from '@aws-sdk/client-ssm'
import { createDataAccess } from '@autodm/core/data'
import { getDb } from '@autodm/core/db'
import { NonRetryableJobError } from '@autodm/core/errors'
import { createLogger } from '@autodm/core/log'
import type { Logger } from '@autodm/core/log'
import { dispatchJob, parseQueueJob } from '@autodm/core/queue'
import type { JobHandlers } from '@autodm/core/queue'
import type { SQSBatchItemFailure, SQSBatchResponse, SQSHandler, SQSRecord } from 'aws-lambda'
import { loadLambdaEnv, memoizeAsync } from '../bootstrap.ts'
import { buildJobHandlers } from '../jobs.ts'

function parseBody(body: string): unknown {
  try {
    return JSON.parse(body)
  } catch (err) {
    throw new NonRetryableJobError('Message body is not JSON', err)
  }
}

/**
 * Runs every record; returns only retryable failures so SQS redelivers just those
 * (and moves them to the DLQ after maxReceiveCount). Permanent failures are logged and acked.
 */
export async function processSqsBatch(
  records: SQSRecord[],
  handlers: JobHandlers,
  logger: Logger,
): Promise<SQSBatchResponse> {
  const failures: SQSBatchItemFailure[] = []
  await Promise.all(
    records.map(async (record) => {
      const attempt = Number(record.attributes.ApproximateReceiveCount) || 1
      const log = logger.child({ messageId: record.messageId, attempt })
      try {
        const job = parseQueueJob(parseBody(record.body))
        await dispatchJob(job, handlers, { logger: log.child({ jobType: job.type }), attempt })
      } catch (err) {
        if (err instanceof NonRetryableJobError) {
          log.error({ err }, 'dropping job that cannot succeed')
        } else {
          log.warn({ err }, 'job failed; SQS will retry')
          failures.push({ itemIdentifier: record.messageId })
        }
      }
    }),
  )
  return { batchItemFailures: failures }
}

export function createWorkerHandler(
  getDeps: () => Promise<{ handlers: JobHandlers; logger: Logger }>,
): SQSHandler {
  return async (event) => {
    const { handlers, logger } = await getDeps()
    return processSqsBatch(event.Records, handlers, logger)
  }
}

const getDeps = memoizeAsync(async () => {
  const env = await loadLambdaEnv({
    base: process.env,
    prefix: process.env.SSM_PARAMETER_PREFIX,
    ssm: new SSMClient({}),
  })
  const logger = createLogger({ level: env.LOG_LEVEL, bindings: { service: 'worker', stage: env.STAGE } })
  const data = await createDataAccess(() => getDb(env))
  return { logger, handlers: buildJobHandlers({ data }) }
})

export const handler = createWorkerHandler(getDeps)
