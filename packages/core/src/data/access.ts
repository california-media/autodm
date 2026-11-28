import type { Collection, Db, Document, ObjectId } from 'mongodb'
import { systemCollection } from '../db/system.ts'
import type { SystemCollectionName } from '../db/system.ts'
import { forOrg } from '../db/tenant.ts'
import type { TenantScope } from '../db/tenant.ts'

/**
 * The only database handle the API layer receives. Tenant data goes through forOrg();
 * non-tenant data through the system allow-list. `db()` exists for core services that need the
 * driver itself (e.g. Better Auth's adapter); route code must not use it.
 */
export interface DataAccess {
  forOrg(orgId: ObjectId): TenantScope
  system<T extends Document>(name: SystemCollectionName): Collection<T>
  db(): Promise<Db>
}

export async function createDataAccess(getDb: () => Promise<Db>): Promise<DataAccess> {
  const db = await getDb()
  return {
    forOrg: (orgId) => forOrg(db, orgId),
    system: <T extends Document>(name: SystemCollectionName) => systemCollection<T>(db, name),
    db: async () => db,
  }
}
