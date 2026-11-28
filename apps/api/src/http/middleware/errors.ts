import { isAppError } from '@autodm/core/errors'
import type { ApiErrorBody } from '@autodm/shared'
import type { Context, ErrorHandler, NotFoundHandler } from 'hono'
import { HTTPException } from 'hono/http-exception'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { AppEnv } from '../types.ts'

function body(c: Context<AppEnv>, code: string, message: string): ApiErrorBody {
  return { error: { code, message, requestId: c.get('requestId') ?? 'unknown' } }
}

export const onError: ErrorHandler<AppEnv> = (err, c) => {
  if (isAppError(err)) {
    if (!err.expose) c.get('logger')?.error({ err }, 'request failed')
    const message = err.expose ? err.message : 'Something went wrong'
    return c.json(body(c, err.code, message), err.httpStatus as ContentfulStatusCode)
  }
  if (err instanceof HTTPException && err.status < 500) {
    return c.json(body(c, 'bad_request', err.message || 'Bad request'), err.status)
  }
  c.get('logger')?.error({ err }, 'unhandled error')
  return c.json(body(c, 'internal_error', 'Something went wrong'), 500)
}

export const onNotFound: NotFoundHandler<AppEnv> = (c) => c.json(body(c, 'not_found', 'Not found'), 404)
