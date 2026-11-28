import { NotFoundError } from '@autodm/core/errors'
import { createSpikePing, getSpikePing } from '@autodm/core/spike'
import type { SpikeCookie, SpikePingCreated } from '@autodm/shared'
import { Hono } from 'hono'
import { getCookie, setCookie } from 'hono/cookie'
import type { AppDeps, AppEnv } from '../types.ts'

const COOKIE = 'autodm_spike'

/** Deploy-spike endpoints: cross-subdomain cookie check and queue latency. Off unless ENABLE_SPIKE_ROUTES. */
export function spikeRoutes(deps: AppDeps) {
  return new Hono<AppEnv>()
    .post('/cookie', (c) => {
      setCookie(c, COOKIE, '1', {
        path: '/',
        httpOnly: true,
        secure: true,
        sameSite: 'Lax',
        maxAge: 600,
        ...(deps.env.COOKIE_DOMAIN ? { domain: deps.env.COOKIE_DOMAIN } : {}),
      })
      return c.body(null, 204)
    })
    .get('/cookie', (c) => {
      const body: SpikeCookie = { present: getCookie(c, COOKIE) === '1' }
      return c.json(body)
    })
    .post('/pings', async (c) => {
      const body: SpikePingCreated = await createSpikePing(await deps.data.db(), deps.queue)
      return c.json(body, 201)
    })
    .get('/pings/:id', async (c) => {
      const ping = await getSpikePing(await deps.data.db(), c.req.param('id'))
      if (!ping) throw new NotFoundError('Ping not found')
      return c.json(ping)
    })
}
