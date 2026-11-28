import type { SendMessageBatchCommand, SendMessageCommand } from '@aws-sdk/client-sqs'
import { describe, expect, it } from 'vitest'
import { SqsQueue } from './sqs.ts'

type Sent = SendMessageCommand | SendMessageBatchCommand

function fakeClient(response: (cmd: Sent) => unknown = () => ({})) {
  const sent: Sent[] = []
  return {
    sent,
    client: {
      async send(cmd: Sent) {
        sent.push(cmd)
        return response(cmd)
      },
    },
  }
}

describe('SqsQueue', () => {
  it('sends one JSON message with the delay', async () => {
    const { client, sent } = fakeClient()
    await new SqsQueue({ client, queueUrl: 'q' }).enqueue({ type: 't', payload: { a: 1 } }, { delaySec: 5 })
    expect(sent[0]?.input).toEqual({ QueueUrl: 'q', MessageBody: '{"type":"t","payload":{"a":1}}', DelaySeconds: 5 })
  })

  it('splits batches into groups of 10', async () => {
    const { client, sent } = fakeClient()
    const jobs = Array.from({ length: 23 }, (_, i) => ({ type: 't', payload: i }))
    await new SqsQueue({ client, queueUrl: 'q' }).enqueueBatch(jobs)
    const sizes = sent.map((cmd) => ('Entries' in cmd.input ? (cmd.input.Entries?.length ?? 0) : -1))
    expect(sizes).toEqual([10, 10, 3])
  })

  it('throws when SQS reports failed batch entries', async () => {
    const { client } = fakeClient(() => ({ Failed: [{ Id: '0', SenderFault: false, Code: 'x' }] }))
    await expect(new SqsQueue({ client, queueUrl: 'q' }).enqueueBatch([{ type: 't', payload: 1 }])).rejects.toThrow()
  })

  it('rejects delays above the 900s SQS limit', async () => {
    const { client } = fakeClient()
    const queue = new SqsQueue({ client, queueUrl: 'q' })
    await expect(queue.enqueue({ type: 't', payload: 1 }, { delaySec: 901 })).rejects.toBeInstanceOf(RangeError)
  })
})
