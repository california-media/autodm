import { SendMessageBatchCommand, SendMessageCommand } from '@aws-sdk/client-sqs'
import type { SendMessageBatchCommandOutput } from '@aws-sdk/client-sqs'
import { assertDelay } from './types.ts'
import type { EnqueueOptions, JobQueue, QueueJob } from './types.ts'

const SQS_BATCH_LIMIT = 10

export interface SqsSender {
  send(command: SendMessageCommand | SendMessageBatchCommand): Promise<unknown>
}

export class SqsQueue implements JobQueue {
  constructor(private readonly opts: { client: SqsSender; queueUrl: string }) {}

  async enqueue(job: QueueJob, options: EnqueueOptions = {}): Promise<void> {
    assertDelay(options.delaySec)
    await this.opts.client.send(
      new SendMessageCommand({
        QueueUrl: this.opts.queueUrl,
        MessageBody: JSON.stringify(job),
        ...(options.delaySec === undefined ? {} : { DelaySeconds: options.delaySec }),
      }),
    )
  }

  async enqueueBatch(jobs: QueueJob[]): Promise<void> {
    for (let start = 0; start < jobs.length; start += SQS_BATCH_LIMIT) {
      const chunk = jobs.slice(start, start + SQS_BATCH_LIMIT)
      const output = (await this.opts.client.send(
        new SendMessageBatchCommand({
          QueueUrl: this.opts.queueUrl,
          Entries: chunk.map((job, i) => ({ Id: String(i), MessageBody: JSON.stringify(job) })),
        }),
      )) as Partial<SendMessageBatchCommandOutput> | undefined
      const failed = output?.Failed ?? []
      if (failed.length > 0) {
        throw new Error(`SQS rejected ${failed.length} of ${chunk.length} messages (${failed[0]?.Code ?? 'unknown'})`)
      }
    }
  }
}
