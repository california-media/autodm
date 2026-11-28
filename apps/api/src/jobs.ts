import type { DataAccess } from '@autodm/core/data'
import type { JobHandlers } from '@autodm/core/queue'
import { handleSpikePing } from '@autodm/core/spike'

/** Job type → handler. Shared by the local InlineQueue and the SQS worker Lambda. */
export function buildJobHandlers(deps: { data: DataAccess }): JobHandlers {
  return {
    'spike.ping': async (job) => handleSpikePing(await deps.data.db(), job.payload),
  }
}
