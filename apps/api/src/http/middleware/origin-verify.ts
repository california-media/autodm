import { createHash, timingSafeEqual } from 'node:crypto'
import { ForbiddenError } from '@autodm/core/errors'
import { createMiddleware } from 'hono/factory'
import type { AppEnv } from '../types.ts'

const digest = (value: string) => createHash('sha256').update(value).digest()

/**
 * CloudFront adds `x-origin-verify: <secret>`; anything reaching the Function URL without it
 * bypassed CloudFront. Compared as SHA-256 digests so length differences don't leak timing.
 */
export const originVerify = (secret: string | undefined) =>
  createMiddleware<AppEnv>(async (c, next) => {
    if (secret !== undefined) {
      const presented = c.req.header('x-origin-verify') ?? ''
      if (!timingSafeEqual(digest(presented), digest(secret))) throw new ForbiddenError()
    }
    await next()
  })
