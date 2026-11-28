import { ChangeMessageVisibilityCommand, SQSClient } from '@aws-sdk/client-sqs'
import { SSMClient } from '@aws-sdk/client-ssm'
import { createDataAccess } from '@autodm/core/data'
import { getDb } from '@autodm/core/db'
import { AppError, NonRetryableJobError, ProviderError } from '@autodm/core/errors'
import { createLogger } from '@autodm/core/log'
import type { Logger } from '@autodm/core/log'
import { computeBackoffSec, dispatchJob, parseQueueJob } from '@autodm/core/queue'
import { SqsQueue } from '@autodm/core/queue/sqs'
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

/** Permanent failures are acknowledged (and logged) instead of retried until the dead-letter queue. */
export function isRetryable(err: unknown): boolean {
  if (err instanceof NonRetryableJobError) return false
  if (err instanceof ProviderError) return err.retryable
  if (err instanceof AppError) return err.httpStatus >= 500
  return true
}

export interface BatchOptions {
  /** Pushes a failed message's next delivery back (exponential backoff with jitter, spec §6.2). */
  setVisibility?: (receiptHandle: string, seconds: number) => Promise<void>
}

/**
 * Runs every record; returns only retryable failures so SQS redelivers just those
 * (and moves them to the DLQ after maxReceiveCount). Permanent failures are logged and acked.
 */
export async function processSqsBatch(
  records: SQSRecord[],
  handlers: JobHandlers,
  logger: Logger,
  opts: BatchOptions = {},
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
        if (!isRetryable(err)) {
          log.error({ err }, 'dropping job that cannot succeed')
          return
        }
        const delay = computeBackoffSec(attempt)
        log.warn({ err, retryInSec: delay }, 'job failed; SQS will retry')
        await opts.setVisibility?.(record.receiptHandle, delay).catch((e: unknown) => log.warn({ err: e }, 'could not delay retry'))
        failures.push({ itemIdentifier: record.messageId })
      }
    }),
  )
  return { batchItemFailures: failures }
}

export function createWorkerHandler(
  getDeps: () => Promise<{ handlers: JobHandlers; logger: Logger; opts?: BatchOptions }>,
): SQSHandler {
  return async (event) => {
    const { handlers, logger, opts } = await getDeps()
    return processSqsBatch(event.Records, handlers, logger, opts)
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
  const sqs = new SQSClient({})
  const queueUrl = env.SQS_QUEUE_URL
  const opts: BatchOptions = queueUrl
    ? {
        setVisibility: async (receiptHandle, seconds) => {
          await sqs.send(new ChangeMessageVisibilityCommand({ QueueUrl: queueUrl, ReceiptHandle: receiptHandle, VisibilityTimeout: seconds }))
        },
      }
    : {}
  if (!queueUrl) throw new Error('SQS_QUEUE_URL is required for the worker')
  // Jobs queue follow-up jobs (an automation run's next step) on the same queue.
  const queue = new SqsQueue({ client: sqs, queueUrl })
  return { logger, handlers: buildJobHandlers({ data, env, queue }), opts }
})

export const handler = createWorkerHandler(getDeps)
