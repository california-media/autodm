import { findAccount, getAccountDetail, resubscribeAccount } from '@autodm/core/accounts'
import { checkMessagesAccess } from '@autodm/core/engine'
import { NotFoundError } from '@autodm/core/errors'
import { ingestWebhook } from '@autodm/core/events'
import { syncPosts } from '@autodm/core/posts'
import { buildPracticeCommentWebhook } from '@autodm/core/practice'
import { getProvider } from '@autodm/core/providers'
import { parseKeyring } from '@autodm/core/security'
import { messagesCheckResultSchema, practiceCommentSchema, resubscribeResultSchema } from '@autodm/shared'
import type { AccountDetail } from '@autodm/shared'
import { Hono } from 'hono'
import { requireUser } from '../middleware/session.ts'
import { requireMember } from '../middleware/tenant.ts'
import type { AppDeps, AppEnv } from '../types.ts'
import { parseBody } from '../validate.ts'

export function accountDetailRoutes(deps: AppDeps) {
  const keyring = parseKeyring(deps.env.TOKEN_ENCRYPTION_KEYS)
  const user = requireUser(deps.auth)
  const member = requireMember(deps)
  const manager = requireMember(deps, { manage: true })

  return new Hono<AppEnv>()
    .get('/w/:workspace/accounts/:id', user, member, async (c) => {
      const body: AccountDetail = await getAccountDetail(c.get('tenant').scope, c.req.param('id'))
      return c.json(body)
    })
    .post('/w/:workspace/accounts/:id/posts/sync', user, manager, async (c) => {
      const tenant = c.get('tenant')
      const account = await findAccount(tenant.scope, c.req.param('id'))
      const synced = await syncPosts({ data: deps.data, env: deps.env, keyring }, tenant.scope, account._id)
      return c.json({ synced })
    })
    .post('/w/:workspace/accounts/:id/resubscribe', user, manager, async (c) => {
      const tenant = c.get('tenant')
      const account = await findAccount(tenant.scope, c.req.param('id'))
      const result = await resubscribeAccount({ data: deps.data, env: deps.env, keyring, logger: c.get('logger') }, tenant.orgId, account._id)
      return c.json(resubscribeResultSchema.parse(result))
    })
    // "Check again" after the owner switched Instagram messages back on: read-only check, then the
    // messages Instagram refused meanwhile are sent.
    .post('/w/:workspace/accounts/:id/messages/check', user, manager, async (c) => {
      const tenant = c.get('tenant')
      const account = await findAccount(tenant.scope, c.req.param('id'))
      const result = await checkMessagesAccess(
        { data: deps.data, env: deps.env, keyring, logger: c.get('logger'), queue: deps.queue },
        tenant.orgId,
        account._id,
      )
      return c.json(messagesCheckResultSchema.parse(result))
    })
    .post('/w/:workspace/practice/comments', user, member, async (c) => {
      const input = await parseBody(c, practiceCommentSchema)
      const account = await findAccount(c.get('tenant').scope, input.accountId)
      if (account.provider !== 'mock') throw new NotFoundError('Account not found')
      const webhook = buildPracticeCommentWebhook(deps.env, account, input)
      const result = await ingestWebhook(
        { data: deps.data, queue: deps.queue, logger: c.get('logger') },
        getProvider(deps.env, 'mock'),
        webhook,
      )
      return c.json({ accepted: result.accepted }, 202)
    })
}
