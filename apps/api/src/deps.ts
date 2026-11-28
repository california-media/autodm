import { createAuth } from '@autodm/core/auth'
import { createDataAccess } from '@autodm/core/data'
import { getMongoClient } from '@autodm/core/db'
import type { Env } from '@autodm/core/env'
import type { Logger } from '@autodm/core/log'
import { createMailer } from '@autodm/core/mail'
import type { JobQueue } from '@autodm/core/queue'
import { organizationHooks } from './hooks.ts'
import type { AppDeps } from './http/types.ts'

/** Wires the dependencies shared by the local server and the Lambda handlers. */
export async function buildDeps(env: Env, logger: Logger, queue: JobQueue): Promise<AppDeps> {
  const client = await getMongoClient(env.MONGODB_URI)
  const db = client.db(env.MONGODB_DB)
  const data = await createDataAccess(async () => db)
  const mailer = createMailer(env, { data, logger })
  const auth = createAuth({ db, client, env, mailer, hooks: organizationHooks(data) })
  return { env, logger, queue, data, auth }
}
