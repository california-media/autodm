import { setupConnectedAccount } from '@autodm/core/accounts'
import type { DataAccess } from '@autodm/core/data'
import { ObjectId } from '@autodm/core/db'
import type { Env } from '@autodm/core/env'
import { NonRetryableJobError } from '@autodm/core/errors'
import { processEvent } from '@autodm/core/events'
import { syncPosts } from '@autodm/core/posts'
import type { JobHandlers } from '@autodm/core/queue'
import { parseKeyring } from '@autodm/core/security'
import { handleSpikePing } from '@autodm/core/spike'
import { z } from 'zod'

const accountJob = z.object({ orgId: z.string().regex(/^[0-9a-f]{24}$/i), accountId: z.string().regex(/^[0-9a-f]{24}$/i) })
const eventJob = z.object({ eventId: z.string() })

function parse<S extends z.ZodType>(schema: S, payload: unknown): z.infer<S> {
  const result = schema.safeParse(payload)
  if (!result.success) throw new NonRetryableJobError('Malformed job payload', result.error)
  return result.data
}

/** Job type → handler. Shared by the local InlineQueue and the SQS worker Lambda. */
export function buildJobHandlers(deps: { data: DataAccess; env: Env }): JobHandlers {
  const keyring = parseKeyring(deps.env.TOKEN_ENCRYPTION_KEYS)

  return {
    'spike.ping': async (job) => handleSpikePing(await deps.data.db(), job.payload),

    'event.process': async (job, ctx) => {
      const { eventId } = parse(eventJob, job.payload)
      await processEvent({ data: deps.data, logger: ctx.logger }, eventId)
    },

    'posts.sync': async (job) => {
      const { orgId, accountId } = parse(accountJob, job.payload)
      await syncPosts({ data: deps.data, env: deps.env, keyring }, deps.data.forOrg(new ObjectId(orgId)), new ObjectId(accountId))
    },

    'account.setup': async (job, ctx) => {
      const { orgId, accountId } = parse(accountJob, job.payload)
      await setupConnectedAccount({ data: deps.data, env: deps.env, keyring, logger: ctx.logger }, new ObjectId(orgId), new ObjectId(accountId))
    },
  }
}
