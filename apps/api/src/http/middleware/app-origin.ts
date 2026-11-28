import { ForbiddenError } from '@autodm/core/errors'
import { createMiddleware } from 'hono/factory'
import type { AppEnv } from '../types.ts'

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

/** CSRF defence: state-changing requests must come from the web app's origin. */
export const requireAppOrigin = (appOrigin: string) =>
  createMiddleware<AppEnv>(async (c, next) => {
    if (MUTATING.has(c.req.method) && c.req.header('origin') !== appOrigin) {
      throw new ForbiddenError('Request origin not allowed')
    }
    await next()
  })
