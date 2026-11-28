import type { Collection, Db, Document } from 'mongodb'
import { TenantViolationError } from '../errors.ts'

/** Collections that are not owned by a tenant. Everything else must go through forOrg(). */
export const SYSTEM_COLLECTIONS = ['spike_pings', 'dev_mailbox'] as const

export type SystemCollectionName = (typeof SYSTEM_COLLECTIONS)[number]

export function systemCollection<T extends Document>(db: Db, name: SystemCollectionName): Collection<T> {
  if (!(SYSTEM_COLLECTIONS as readonly string[]).includes(name)) {
    throw new TenantViolationError(`"${String(name)}" is not a system collection; use forOrg()`)
  }
  return db.collection<T>(name)
}
