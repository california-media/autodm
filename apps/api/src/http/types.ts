import type { Auth } from '@autodm/core/auth'
import type { DataAccess } from '@autodm/core/data'
import type { Env } from '@autodm/core/env'
import type { Logger } from '@autodm/core/log'
import type { JobQueue } from '@autodm/core/queue'
import type { Tenant } from './middleware/tenant.ts'

export interface AppDeps {
  env: Env
  logger: Logger
  data: DataAccess
  queue: JobQueue
  auth: Auth
}

export interface SessionUser {
  id: string
  name: string
  email: string
}

export type AppEnv = {
  Variables: {
    requestId: string
    logger: Logger
    /** Set by requireUser. */
    user: SessionUser
    sessionId: string
    /** Set by requireMember. */
    tenant: Tenant
  }
}
