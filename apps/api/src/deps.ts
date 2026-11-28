import { createDataAccess } from '@autodm/core/data'
import { getDb } from '@autodm/core/db'
import type { Env } from '@autodm/core/env'
import type { Logger } from '@autodm/core/log'
import type { JobQueue } from '@autodm/core/queue'
import type { AppDeps } from './http/types.ts'

/** Wires the dependencies shared by the local server and the Lambda handlers. */
export async function buildDeps(env: Env, logger: Logger, queue: JobQueue): Promise<AppDeps> {
  const data = await createDataAccess(() => getDb(env))
  return { env, logger, queue, data }
}
