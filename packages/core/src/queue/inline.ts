import type { Logger } from '../log.ts'
import { assertDelay, dispatchJob } from './types.ts'
import type { EnqueueOptions, JobHandlers, JobQueue, QueueJob } from './types.ts'

/** In-process queue for local development and tests. Same contract as SQS, no retries. */
export class InlineQueue implements JobQueue {
  private readonly pending = new Set<Promise<void>>()

  constructor(
    private readonly getHandlers: () => JobHandlers,
    private readonly opts: { logger: Logger },
  ) {}

  async enqueue(job: QueueJob, options: EnqueueOptions = {}): Promise<void> {
    assertDelay(options.delaySec)
    const delayMs = (options.delaySec ?? 0) * 1000
    const run = new Promise<void>((resolve) => {
      setTimeout(() => {
        dispatchJob(job, this.getHandlers(), { logger: this.opts.logger, attempt: 1, finalAttempt: true })
          .catch((err: unknown) => this.opts.logger.error({ err, jobType: job.type }, 'inline job failed'))
          .finally(resolve)
      }, delayMs)
    })
    this.pending.add(run)
    void run.finally(() => this.pending.delete(run))
  }

  async enqueueBatch(jobs: QueueJob[]): Promise<void> {
    for (const job of jobs) await this.enqueue(job)
  }

  /** Resolves once every queued job (including jobs enqueued by jobs) has finished. */
  async drain(): Promise<void> {
    while (this.pending.size > 0) {
      await Promise.all([...this.pending])
    }
  }
}
