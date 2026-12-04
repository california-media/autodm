import type { Collection, Db, Document } from 'mongodb'
import { TenantViolationError } from '../errors.ts'

/** Collections that are not owned by a tenant. Everything else must go through forOrg(). */
export const SYSTEM_COLLECTIONS = [
  'spike_pings',
  'dev_mailbox',
  // Better Auth collections (owned by the auth library; read by membership lookups).
  'user',
  'organization',
  'member',
  // Connect flow: one-time OAuth states and the one-trial-per-account ledger (cross-workspace by design).
  'oauth_states',
  'trial_claims',
  // Meta data-deletion confirmations (status page lookups).
  'meta_deletion_requests',
  // Incoming platform events, before they are matched to a workspace.
  'webhook_events',
  // Fixed-window send counters, keyed by account (spec §6.5); expire by TTL.
  'rate_limits',
  // Per platform: background checks paused until this time (the app's request allowance is shared).
  'provider_backoff',
] as const

export type SystemCollectionName = (typeof SYSTEM_COLLECTIONS)[number]

export function systemCollection<T extends Document>(db: Db, name: SystemCollectionName): Collection<T> {
  if (!(SYSTEM_COLLECTIONS as readonly string[]).includes(name)) {
    throw new TenantViolationError(`"${String(name)}" is not a system collection; use forOrg()`)
  }
  return db.collection<T>(name)
}
