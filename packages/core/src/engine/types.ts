import type { EdgeCondition, GraphNodeType, ProviderId } from '@autodm/shared'
import type { DataAccess } from '../data/access.ts'
import type { ObjectId, TenantDoc } from '../db/index.ts'
import type { Env } from '../env.ts'
import type { Logger } from '../log.ts'
import type { SocialProvider } from '../providers/types.ts'
import type { JobQueue } from '../queue/types.ts'
import type { Keyring } from '../security/crypto.ts'
import type { PolicyReason, SendKind } from './policy.ts'

export interface EngineDeps {
  data: DataAccess
  env: Env
  keyring: Keyring
  logger: Logger
  queue: JobQueue
  /** Tests swap the platform or its hourly limits; production uses the registry and HOURLY_LIMITS. */
  providerFor?: (id: ProviderId) => SocialProvider
  limitsFor?: (id: ProviderId) => Partial<Record<SendKind, number>>
  now?: () => Date
}

export type RunStatus = 'running' | 'waiting' | 'completed' | 'failed' | 'skipped' | 'cancelled'

export interface RunLogEntry {
  nodeId: string
  kind: GraphNodeType
  status: 'sent' | 'skipped_policy' | 'failed' | 'waiting' | 'tapped' | 'done'
  reason?: PolicyReason | string
  /** What was sent (or would have been), for the run log. */
  text?: string
  /** follow_check only. */
  result?: Exclude<EdgeCondition, 'tapped'>
  at: Date
}

export type RunDoc = TenantDoc & {
  automationId: ObjectId
  version: number
  accountId: ObjectId
  contactId: ObjectId
  /** The platform's comment id (the trigger key: one run per automation and comment). */
  commentId: string
  commentDocId: ObjectId
  postId: string | null
  /** `<contactId>:<postId>`: one run per person per post. Unset when a run ends having sent nothing. */
  cooldownKey?: string
  status: RunStatus
  cursor: string
  /** How many times each node has run: the `attempt` that keeps sends idempotent across tap loops. */
  visits: Record<string, number>
  /** Nodes run since the person's last action (the 25-step budget resets on each tap). */
  steps: number
  log: RunLogEntry[]
  error?: string
  lockedUntil?: Date | null
  lockToken?: string | null
  createdAt: Date
  updatedAt: Date
}

export type RunStepDoc = TenantDoc & {
  runId: ObjectId
  nodeId: string
  attempt: number
  kind: SendKind
  status: 'sending' | 'sent' | 'failed' | 'skipped_policy'
  providerRef?: string
  reason?: string
  createdAt: Date
  updatedAt: Date
}

export const RUN_STEP_JOB = 'run.step'
