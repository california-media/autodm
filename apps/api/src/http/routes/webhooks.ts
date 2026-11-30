import { NotFoundError } from '@autodm/core/errors'
import { ingestWebhook } from '@autodm/core/events'
import { getProvider } from '@autodm/core/providers'
import { providerIdSchema } from '@autodm/shared'
import { Hono } from 'hono'
import type { AppDeps, AppEnv } from '../types.ts'

/**
 * Platform webhooks (outside /v1: no browser Origin/JSON rules; trust comes from the signature).
 * Meta needs a fast 200, so work beyond storing + queueing happens in the worker.
 */
export function webhookRoutes(deps: AppDeps) {
  const providerFor = (raw: string) => {
    const id = providerIdSchema.safeParse(raw)
    if (!id.success) throw new NotFoundError()
    return getProvider(deps.env, id.data)
  }

  return new Hono<AppEnv>()
    .get('/:provider', (c) => {
      providerFor(c.req.param('provider'))
      const ok =
        c.req.query('hub.mode') === 'subscribe' &&
        Boolean(deps.env.META_WEBHOOK_VERIFY_TOKEN) &&
        c.req.query('hub.verify_token') === deps.env.META_WEBHOOK_VERIFY_TOKEN
      c.get('logger').info({ provider: c.req.param('provider'), ok }, ok ? 'webhook address verified' : 'webhook verification refused (verify token mismatch)')
      return ok ? c.text(c.req.query('hub.challenge') ?? '') : c.text('Forbidden', 403)
    })
    .post('/:provider', async (c) => {
      const provider = providerFor(c.req.param('provider'))
      const rawBody = await c.req.text()
      await ingestWebhook({ data: deps.data, queue: deps.queue, logger: c.get('logger') }, provider, {
        rawBody,
        headers: c.req.raw.headers,
      })
      return c.text('EVENT_RECEIVED')
    })
}
