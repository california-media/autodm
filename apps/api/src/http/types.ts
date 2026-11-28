import type { Db } from '@autodm/core/db'
import type { Env } from '@autodm/core/env'
import type { Logger } from '@autodm/core/log'
import type { JobQueue } from '@autodm/core/queue'

export interface AppDeps {
  env: Env
  logger: Logger
  getDb: () => Promise<Db>
  queue: JobQueue
}

export type AppEnv = {
  Variables: {
    requestId: string
    logger: Logger
  }
}
