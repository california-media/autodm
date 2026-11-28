import type { Db } from '@autodm/core/db'
import type { JobHandlers } from '@autodm/core/queue'
import { handleSpikePing } from '@autodm/core/spike'

/** Job type → handler. Shared by the local InlineQueue and the SQS worker Lambda. */
export function buildJobHandlers(deps: { getDb: () => Promise<Db> }): JobHandlers {
  return {
    'spike.ping': async (job) => handleSpikePing(await deps.getDb(), job.payload),
  }
}
