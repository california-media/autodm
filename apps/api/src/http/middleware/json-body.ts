import { AppError } from '@autodm/core/errors'
import { createMiddleware } from 'hono/factory'
import type { AppEnv } from '../types.ts'

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

/**
 * Mutating requests that carry a body must be JSON (spec §13). Browsers can send text/plain or
 * form bodies cross-site without a preflight; requiring JSON forces a CORS preflight.
 */
export const requireJsonBody = () =>
  createMiddleware<AppEnv>(async (c, next) => {
    if (MUTATING.has(c.req.method)) {
      const length = Number(c.req.header('content-length') ?? '0')
      const hasBody = length > 0 || c.req.header('transfer-encoding') !== undefined
      const type = (c.req.header('content-type') ?? '').split(';')[0]?.trim().toLowerCase()
      if (hasBody && type !== 'application/json') {
        throw new AppError('Send the request body as JSON', { code: 'unsupported_media_type', httpStatus: 415 })
      }
    }
    await next()
  })
