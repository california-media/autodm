import { describe, expect, it } from 'vitest'
import { apiErrorSchema } from './errors.ts'
import { healthResponseSchema } from './health.ts'
import { spikeCookieSchema, spikePingCreatedSchema, spikePingSchema } from './spike.ts'

const NOW = '2026-11-28T00:00:00.000Z'

describe('healthResponseSchema', () => {
  it('accepts an ok response', () => {
    expect(healthResponseSchema.parse({ status: 'ok', version: '1', time: NOW }).status).toBe('ok')
  })

  it('rejects any other status or a non-ISO time', () => {
    expect(() => healthResponseSchema.parse({ status: 'down', version: '1', time: NOW })).toThrow()
    expect(() => healthResponseSchema.parse({ status: 'ok', version: '1', time: 'yesterday' })).toThrow()
  })
})

describe('apiErrorSchema', () => {
  it('requires code, message and requestId', () => {
    expect(apiErrorSchema.parse({ error: { code: 'x', message: 'y', requestId: 'r' } }).error.requestId).toBe('r')
    expect(() => apiErrorSchema.parse({ error: { code: 'x', message: 'y' } })).toThrow()
  })
})

describe('spike schemas', () => {
  it('allows an unprocessed ping', () => {
    const ping = spikePingSchema.parse({ id: 'a', sentAt: NOW, processedAt: null, latencyMs: null })
    expect(ping.latencyMs).toBeNull()
  })

  it('parses created and cookie responses', () => {
    expect(spikePingCreatedSchema.parse({ id: 'abc' }).id).toBe('abc')
    expect(spikeCookieSchema.parse({ present: true }).present).toBe(true)
    expect(() => spikeCookieSchema.parse({ present: 'yes' })).toThrow()
  })
})
