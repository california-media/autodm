import { deletionRequestStatus, disconnectInstagramUser, parseSignedRequest, recordDeletionRequest } from '@autodm/core/meta'
import { parseKeyring } from '@autodm/core/security'
import { Hono } from 'hono'
import type { Context } from 'hono'
import type { AppDeps, AppEnv } from '../types.ts'

/** Meta's required app callbacks (configured in the Meta developer dashboard). */
export function metaRoutes(deps: AppDeps, appSecrets: string[]) {
  const keyring = parseKeyring(deps.env.TOKEN_ENCRYPTION_KEYS)

  const userFrom = async (c: Context<AppEnv>): Promise<string | null> => {
    const body = await c.req.parseBody().catch(() => ({}) as Record<string, unknown>)
    const signed = typeof body.signed_request === 'string' ? body.signed_request : ''
    for (const secret of appSecrets) {
      const userId = parseSignedRequest(signed, secret)?.user_id
      if (userId) return userId
    }
    return null
  }
  const invalid = (c: Context<AppEnv>) =>
    c.json({ error: { code: 'invalid_signed_request', message: 'Invalid signed request', requestId: c.get('requestId') } }, 400)

  return new Hono<AppEnv>()
    .post('/deauthorize', async (c) => {
      const userId = await userFrom(c)
      if (!userId) return invalid(c)
      await disconnectInstagramUser({ data: deps.data, keyring, logger: c.get('logger') }, userId, 'deauthorized')
      return c.body(null, 200)
    })
    .post('/data-deletion', async (c) => {
      const userId = await userFrom(c)
      if (!userId) return invalid(c)
      const found = await disconnectInstagramUser({ data: deps.data, keyring, logger: c.get('logger') }, userId, 'data_deletion')
      const code = await recordDeletionRequest({ data: deps.data }, userId, found)
      return c.json({ url: `${deps.env.APP_ORIGIN}/data-deletion/status?code=${code}`, confirmation_code: code })
    })
    .get('/data-deletion/:code', async (c) => {
      const status = await deletionRequestStatus({ data: deps.data }, c.req.param('code'))
      return status ? c.json(status) : c.json({ code: c.req.param('code'), status: 'unknown' }, 404)
    })
}
