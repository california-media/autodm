import { setupConnectedAccount } from '@autodm/core/accounts'
import type { DataAccess } from '@autodm/core/data'
import { ObjectId } from '@autodm/core/db'
import type { Env } from '@autodm/core/env'
import { handleProcessedEvent, RUN_STEP_JOB, runStepJob } from '@autodm/core/engine'
import { NonRetryableJobError } from '@autodm/core/errors'
import { processEvent, quickTapCheck, TAP_CHECK_JOB } from '@autodm/core/events'
import type { Logger } from '@autodm/core/log'
import { syncPosts } from '@autodm/core/posts'
import { MAX_RECEIVE_COUNT } from '@autodm/core/queue'
import type { JobHandlers, JobQueue } from '@autodm/core/queue'
import { parseKeyring } from '@autodm/core/security'
import { handleSpikePing } from '@autodm/core/spike'
import { z } from 'zod'

const accountJob = z.object({ orgId: z.string().regex(/^[0-9a-f]{24}$/i), accountId: z.string().regex(/^[0-9a-f]{24}$/i) })
const eventJob = z.object({ eventId: z.string() })
const runJob = z.object({ orgId: z.string().regex(/^[0-9a-f]{24}$/i), runId: z.string().regex(/^[0-9a-f]{24}$/i) })
const tapCheckJob = runJob.extend({ waitingSince: z.iso.datetime(), check: z.number().int().min(0).max(100) })

function parse<S extends z.ZodType>(schema: S, payload: unknown): z.infer<S> {
  const result = schema.safeParse(payload)
  if (!result.success) throw new NonRetryableJobError('Malformed job payload', result.error)
  return result.data
}

/** Job type → handler. Shared by the local InlineQueue and the SQS worker Lambda. */
export function buildJobHandlers(deps: { data: DataAccess; env: Env; queue: JobQueue }): JobHandlers {
  const keyring = parseKeyring(deps.env.TOKEN_ENCRYPTION_KEYS)
  const engine = (logger: Logger) => ({ data: deps.data, env: deps.env, keyring, logger, queue: deps.queue })

  return {
    'spike.ping': async (job) => handleSpikePing(await deps.data.db(), job.payload),

    'event.process': async (job, ctx) => {
      const { eventId } = parse(eventJob, job.payload)
      const result = await processEvent({ data: deps.data, logger: ctx.logger }, eventId)
      await handleProcessedEvent(engine(ctx.logger), result)
    },

    [RUN_STEP_JOB]: async (job, ctx) => {
      const { orgId, runId } = parse(runJob, job.payload)
      await runStepJob(engine(ctx.logger), new ObjectId(orgId), new ObjectId(runId), {
        finalAttempt: ctx.finalAttempt ?? ctx.attempt >= MAX_RECEIVE_COUNT,
      })
    },

    // A few seconds after a button: look for the tap in the conversation (Meta may not notify).
    [TAP_CHECK_JOB]: async (job, ctx) => {
      await quickTapCheck({ data: deps.data, env: deps.env, keyring, logger: ctx.logger, queue: deps.queue }, parse(tapCheckJob, job.payload))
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
