import { randomUUID } from 'node:crypto'
import type { Logger } from '@autodm/core/log'
import { createMiddleware } from 'hono/factory'
import type { AppEnv } from '../types.ts'

export const requestId = (logger: Logger) =>
  createMiddleware<AppEnv>(async (c, next) => {
    const id = randomUUID()
    c.set('requestId', id)
    c.set('logger', logger.child({ requestId: id }))
    c.header('x-request-id', id)
    await next()
  })
