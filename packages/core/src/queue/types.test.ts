import { describe, expect, it, vi } from 'vitest'
import { NonRetryableJobError } from '../errors.ts'
import { createLogger } from '../log.ts'
import { dispatchJob, parseQueueJob } from './types.ts'

const ctx = { logger: createLogger({ level: 'fatal' }), attempt: 1 }

describe('dispatchJob', () => {
  it('calls the handler registered for the job type', async () => {
    const handler = vi.fn(async () => {})
    const job = { type: 'greet', payload: { name: 'a' } }
    await dispatchJob(job, { greet: handler }, ctx)
    expect(handler).toHaveBeenCalledWith(job, ctx)
  })

  it('treats unknown job types as non-retryable', async () => {
    await expect(dispatchJob({ type: 'nope', payload: {} }, {}, ctx)).rejects.toBeInstanceOf(NonRetryableJobError)
  })
})

describe('parseQueueJob', () => {
  it('accepts a well-formed job', () => {
    expect(parseQueueJob({ type: 't', payload: { a: 1 }, orgId: 'o' })).toEqual({
      type: 't',
      payload: { a: 1 },
      orgId: 'o',
    })
  })

  it('rejects malformed jobs as non-retryable', () => {
    expect(() => parseQueueJob({ payload: 1 })).toThrow(NonRetryableJobError)
    expect(() => parseQueueJob('x')).toThrow(NonRetryableJobError)
    expect(() => parseQueueJob({ type: '', payload: 1 })).toThrow(NonRetryableJobError)
  })
})
