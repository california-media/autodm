import { describe, expect, it, vi } from 'vitest'
import { createLogger } from '../log.ts'
import { InlineQueue } from './inline.ts'

const logger = createLogger({ level: 'fatal' })

describe('InlineQueue', () => {
  it('runs the handler asynchronously, once, with attempt 1', async () => {
    const handler = vi.fn(async () => {})
    const queue = new InlineQueue(() => ({ greet: handler }), { logger })
    await queue.enqueue({ type: 'greet', payload: 1 })
    expect(handler).not.toHaveBeenCalled()
    await queue.drain()
    expect(handler).toHaveBeenCalledTimes(1)
    expect(handler).toHaveBeenCalledWith({ type: 'greet', payload: 1 }, expect.objectContaining({ attempt: 1 }))
  })

  it('runs every job in a batch', async () => {
    const handler = vi.fn(async () => {})
    const queue = new InlineQueue(() => ({ t: handler }), { logger })
    await queue.enqueueBatch([1, 2, 3].map((payload) => ({ type: 't', payload })))
    await queue.drain()
    expect(handler).toHaveBeenCalledTimes(3)
  })

  it('logs handler failures instead of throwing', async () => {
    const queue = new InlineQueue(() => ({ boom: async () => Promise.reject(new Error('x')) }), { logger })
    await queue.enqueue({ type: 'boom', payload: null })
    await expect(queue.drain()).resolves.toBeUndefined()
  })

  it('honours delays', async () => {
    vi.useFakeTimers()
    try {
      const handler = vi.fn(async () => {})
      const queue = new InlineQueue(() => ({ t: handler }), { logger })
      await queue.enqueue({ type: 't', payload: 1 }, { delaySec: 5 })
      await vi.advanceTimersByTimeAsync(4_000)
      expect(handler).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1_000)
      expect(handler).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('rejects delays outside 0..900 seconds', async () => {
    const queue = new InlineQueue(() => ({}), { logger })
    await expect(queue.enqueue({ type: 't', payload: 1 }, { delaySec: 901 })).rejects.toBeInstanceOf(RangeError)
    await expect(queue.enqueue({ type: 't', payload: 1 }, { delaySec: -1 })).rejects.toBeInstanceOf(RangeError)
  })
})
