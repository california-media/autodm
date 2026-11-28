import { NonRetryableJobError, ProviderError } from '@autodm/core/errors'
import { createLogger } from '@autodm/core/log'
import type { SQSRecord } from 'aws-lambda'
import { describe, expect, it, vi } from 'vitest'
import { processSqsBatch } from './worker.ts'

const logger = createLogger({ level: 'fatal' })

function rec(messageId: string, body: unknown, receiveCount = '3'): SQSRecord {
  return {
    messageId,
    receiptHandle: `rh-${messageId}`,
    body: typeof body === 'string' ? body : JSON.stringify(body),
    attributes: {
      ApproximateReceiveCount: receiveCount,
      SentTimestamp: '0',
      SenderId: 's',
      ApproximateFirstReceiveTimestamp: '0',
    },
    messageAttributes: {},
    md5OfBody: '',
    eventSource: 'aws:sqs',
    eventSourceARN: 'arn:aws:sqs:us-east-1:1:q',
    awsRegion: 'us-east-1',
  }
}

describe('processSqsBatch', () => {
  it('reports only retryable failures back to SQS', async () => {
    const ok = vi.fn(async () => {})
    const handlers = {
      ok,
      fails: async () => Promise.reject(new Error('temporary')),
      permanent: async () => Promise.reject(new NonRetryableJobError('bad data')),
    }
    const result = await processSqsBatch(
      [
        rec('1', { type: 'ok', payload: 1 }),
        rec('2', { type: 'fails', payload: 1 }),
        rec('3', 'not json'),
        rec('4', { type: 'unknownType', payload: 1 }),
        rec('5', { type: 'permanent', payload: 1 }),
      ],
      handlers,
      logger,
    )
    expect(result.batchItemFailures).toEqual([{ itemIdentifier: '2' }])
  })

  it('passes the SQS receive count as the attempt number', async () => {
    const ok = vi.fn(async () => {})
    await processSqsBatch([rec('1', { type: 'ok', payload: 1 }, '3')], { ok }, logger)
    expect(ok).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'ok' }),
      expect.objectContaining({ attempt: 3 }),
    )
  })
})

describe('retry backoff', () => {
  it('delays retryable failures with exponential backoff and acks permanent ones', async () => {
    const setVisibility = vi.fn(async () => {})
    const handlers = {
      flaky: async () => Promise.reject(new ProviderError('slow down', 'graph_4', true)),
      dead: async () => Promise.reject(new ProviderError('token expired', 'token_invalid', false)),
    }
    const result = await processSqsBatch(
      [rec('1', { type: 'flaky', payload: 1 }, '2'), rec('2', { type: 'dead', payload: 1 }, '1')],
      handlers,
      logger,
      { setVisibility },
    )
    expect(result.batchItemFailures).toEqual([{ itemIdentifier: '1' }])
    expect(setVisibility).toHaveBeenCalledTimes(1)
    const [handle, seconds] = setVisibility.mock.calls[0] as unknown as [string, number]
    expect(handle).toBe('rh-1')
    expect(seconds).toBeGreaterThanOrEqual(1)
    expect(seconds).toBeLessThanOrEqual(20)
  })
})
