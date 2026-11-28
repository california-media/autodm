import type { CreateIndexesOptions, Db } from 'mongodb'

export interface IndexSpec {
  collection: string
  key: Record<string, 1 | -1 | 'text'>
  options?: CreateIndexesOptions & { name: string }
  /** Tenant-owned collection: the index must lead with orgId. */
  tenant: boolean
}

export const INDEXES: IndexSpec[] = [
  {
    collection: 'spike_pings',
    key: { createdAt: 1 },
    options: { name: 'ttl_createdAt', expireAfterSeconds: 86400 },
    tenant: false,
  },
  {
    collection: 'dev_mailbox',
    key: { createdAt: 1 },
    options: { name: 'ttl_createdAt', expireAfterSeconds: 86400 },
    tenant: false,
  },
  { collection: 'dev_mailbox', key: { to: 1, createdAt: -1 }, options: { name: 'to_createdAt' }, tenant: false },
  { collection: 'audit_logs', key: { orgId: 1, _id: -1 }, options: { name: 'org_newest' }, tenant: true },
]

export function assertTenantIndexes(specs: IndexSpec[]): void {
  for (const spec of specs) {
    if (spec.tenant && Object.keys(spec.key)[0] !== 'orgId') {
      const indexName = spec.options?.name ?? JSON.stringify(spec.key)
      throw new Error(`Tenant index ${spec.collection}.${indexName} must lead with orgId`)
    }
  }
}

/** Creates every registered index. Safe to run on every deploy. Returns the index names. */
export async function ensureIndexes(db: Db, specs: IndexSpec[] = INDEXES): Promise<string[]> {
  assertTenantIndexes(specs)
  const names: string[] = []
  for (const spec of specs) {
    names.push(await db.collection(spec.collection).createIndex(spec.key, spec.options ?? {}))
  }
  return names
}
