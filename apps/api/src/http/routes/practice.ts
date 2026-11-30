import { findAccount } from '@autodm/core/accounts'
import { NotFoundError } from '@autodm/core/errors'
import { ingestWebhook } from '@autodm/core/events'
import { buildPracticeMessageWebhook, markPracticeFollowing } from '@autodm/core/practice'
import { getProvider } from '@autodm/core/providers'
import { practiceMessageSchema } from '@autodm/shared'
import { Hono } from 'hono'
import { requireUser } from '../middleware/session.ts'
import { requireMember } from '../middleware/tenant.ts'
import type { AppDeps, AppEnv } from '../types.ts'
import { parseBody } from '../validate.ts'

/** Practice account only: play the other person — send the account a message or tap a button it sent. */
export function practiceRoutes(deps: AppDeps) {
  const user = requireUser(deps.auth)
  const member = requireMember(deps)

  return new Hono<AppEnv>().post('/w/:workspace/practice/messages', user, member, async (c) => {
    const input = await parseBody(c, practiceMessageSchema)
    const scope = c.get('tenant').scope
    const account = await findAccount(scope, input.accountId)
    if (account.provider !== 'mock') throw new NotFoundError('Account not found')
    if (input.follow) await markPracticeFollowing(scope, account._id, input.username)
    const webhook = buildPracticeMessageWebhook(deps.env, account, {
      username: input.username,
      text: input.text,
      ...(input.payload ? { payload: input.payload } : {}),
    })
    const result = await ingestWebhook({ data: deps.data, queue: deps.queue, logger: c.get('logger') }, getProvider(deps.env, 'mock'), webhook)
    return c.json({ accepted: result.accepted }, 202)
  })
}
