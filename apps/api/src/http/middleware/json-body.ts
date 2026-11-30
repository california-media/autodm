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
      const type = (c.req.header('content-type') ?? '').split(';')[0]?.trim().toLowerCase()
      if (type !== 'application/json') {
        const length = Number(c.req.header('content-length') ?? '0')
        // Proxies and tunnels may re-send an empty body as chunked (no content-length): look before refusing.
        // Hono caches the text, so handlers can still read the body afterwards.
        const hasBody = length > 0 || (c.req.header('transfer-encoding') !== undefined && (await c.req.text()).length > 0)
        if (hasBody) throw new AppError('Send the request body as JSON', { code: 'unsupported_media_type', httpStatus: 415 })
      }
    }
    await next()
  })
