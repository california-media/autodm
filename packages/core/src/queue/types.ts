import { z } from 'zod'
import { NonRetryableJobError } from '../errors.ts'
import type { Logger } from '../log.ts'

/** SQS caps DelaySeconds at 15 minutes; longer waits go through scheduled jobs (Phase 3). */
export const MAX_DELAY_SEC = 900

export interface QueueJob {
  type: string
  payload: unknown
  orgId?: string
}

export interface EnqueueOptions {
  delaySec?: number
}

export interface JobQueue {
  enqueue(job: QueueJob, opts?: EnqueueOptions): Promise<void>
  enqueueBatch(jobs: QueueJob[]): Promise<void>
}

/** Deliveries before SQS moves a job to the dead-letter queue (infra uses the same number). */
export const MAX_RECEIVE_COUNT = 6

export interface JobContext {
  logger: Logger
  /** 1 on first delivery; SQS ApproximateReceiveCount afterwards. */
  attempt: number
  /** No retry follows a failure of this delivery (last SQS attempt, or the local queue). */
  finalAttempt?: boolean
}

export type JobHandler = (job: QueueJob, ctx: JobContext) => Promise<void>

export type JobHandlers = Record<string, JobHandler>

const queueJobSchema = z.object({
  type: z.string().min(1),
  payload: z.unknown(),
  orgId: z.string().min(1).optional(),
})

export function parseQueueJob(raw: unknown): QueueJob {
  const result = queueJobSchema.safeParse(raw)
  if (!result.success) throw new NonRetryableJobError('Malformed queue job', result.error)
  const { type, payload, orgId } = result.data
  return orgId === undefined ? { type, payload } : { type, payload, orgId }
}

export async function dispatchJob(job: QueueJob, handlers: JobHandlers, ctx: JobContext): Promise<void> {
  const handler = handlers[job.type]
  if (!handler) throw new NonRetryableJobError(`No handler for job type "${job.type}"`)
  await handler(job, ctx)
}

export function assertDelay(delaySec: number | undefined): void {
  if (delaySec === undefined) return
  if (!Number.isInteger(delaySec) || delaySec < 0 || delaySec > MAX_DELAY_SEC) {
    throw new RangeError(`delaySec must be an integer between 0 and ${MAX_DELAY_SEC}`)
  }
}
