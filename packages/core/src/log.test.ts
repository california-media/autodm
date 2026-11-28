import { Writable } from 'node:stream'
import { describe, expect, it } from 'vitest'
import { createLogger } from './log.ts'

function capture() {
  const chunks: string[] = []
  const destination = new Writable({
    write(chunk: Buffer, _enc, cb) {
      chunks.push(chunk.toString())
      cb()
    },
  })
  return { destination, output: () => chunks.join('') }
}

describe('createLogger', () => {
  it('redacts passwords and authorization headers', () => {
    const { destination, output } = capture()
    const logger = createLogger({ level: 'info', destination })
    logger.info({ user: { password: 'p@ss' }, req: { headers: { authorization: 'Bearer abc' } } }, 'x')
    expect(output()).toContain('[redacted]')
    expect(output()).not.toContain('p@ss')
    expect(output()).not.toContain('Bearer abc')
  })

  it('redacts tokens, secrets, cookies and the origin-verify header', () => {
    const { destination, output } = capture()
    const logger = createLogger({ level: 'info', destination })
    logger.info({
      account: { accessToken: 'at-1', refreshToken: 'rt-1', token: 't-1', secret: 's-1' },
      req: { headers: { cookie: 'sid=abc', 'x-origin-verify': 'ov-1' } },
    })
    for (const leaked of ['at-1', 'rt-1', 't-1', 's-1', 'sid=abc', 'ov-1']) {
      expect(output()).not.toContain(leaked)
    }
  })

  it('includes bindings and respects the level', () => {
    const { destination, output } = capture()
    const logger = createLogger({ level: 'warn', bindings: { service: 'api' }, destination })
    logger.info('hidden')
    logger.warn('shown')
    expect(output()).not.toContain('hidden')
    expect(output()).toContain('"service":"api"')
  })
})
