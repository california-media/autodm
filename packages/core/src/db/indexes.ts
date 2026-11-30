import type { CreateIndexesOptions, Db } from 'mongodb'

export interface IndexSpec {
  collection: string
  key: Record<string, 1 | -1 | 'text'>
  options?: CreateIndexesOptions & { name: string }
  /** Tenant-owned collection: the index must lead with orgId. */
  tenant: boolean
  /** A deliberate cross-workspace index (e.g. global uniqueness). Exempt from the orgId rule; say why. */
  crossTenant?: { reason: string }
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
  {
    collection: 'social_accounts',
    key: { provider: 1, providerAccountId: 1 },
    options: { name: 'one_workspace_per_account', unique: true },
    tenant: true,
    crossTenant: { reason: 'a social account may be connected to one workspace only' },
  },
  { collection: 'social_accounts', key: { orgId: 1, provider: 1 }, options: { name: 'org_provider' }, tenant: true },
  {
    collection: 'trial_claims',
    key: { provider: 1, providerAccountId: 1 },
    options: { name: 'one_trial_per_account', unique: true },
    tenant: false,
  },
  { collection: 'oauth_states', key: { expiresAt: 1 }, options: { name: 'ttl_expiresAt', expireAfterSeconds: 0 }, tenant: false },
  {
    collection: 'webhook_events',
    key: { provider: 1, dedupeKey: 1 },
    options: { name: 'one_per_event', unique: true },
    tenant: false,
  },
  {
    collection: 'webhook_events',
    key: { receivedAt: 1 },
    options: { name: 'ttl_receivedAt', expireAfterSeconds: 30 * 86400 },
    tenant: false,
  },
  { collection: 'comments', key: { orgId: 1, accountId: 1, providerCommentId: 1 }, options: { name: 'one_per_comment', unique: true }, tenant: true },
  { collection: 'comments', key: { orgId: 1, accountId: 1, createdAt: -1 }, options: { name: 'org_account_newest' }, tenant: true },
  { collection: 'contacts', key: { orgId: 1, accountId: 1, providerUserId: 1 }, options: { name: 'one_per_person', unique: true }, tenant: true },
  { collection: 'social_posts', key: { orgId: 1, accountId: 1, providerPostId: 1 }, options: { name: 'one_per_post', unique: true }, tenant: true },
  { collection: 'social_posts', key: { orgId: 1, accountId: 1, postedAt: -1 }, options: { name: 'org_account_newest' }, tenant: true },
  { collection: 'practice_outbox', key: { orgId: 1, accountId: 1, _id: -1 }, options: { name: 'org_account_newest' }, tenant: true },
  {
    collection: 'automations',
    key: { orgId: 1, 'trigger.accountId': 1, status: 1, createdAt: 1 },
    options: { name: 'live_by_account' },
    tenant: true,
  },
  { collection: 'automations', key: { orgId: 1, status: 1, createdAt: 1 }, options: { name: 'org_status' }, tenant: true },
  { collection: 'rate_limits', key: { expiresAt: 1 }, options: { name: 'ttl_expiresAt', expireAfterSeconds: 0 }, tenant: false },
  {
    collection: 'automation_runs',
    key: { orgId: 1, automationId: 1, commentId: 1 },
    options: { name: 'one_run_per_comment', unique: true },
    tenant: true,
  },
  {
    // Once per person per post; released (cooldownKey unset) when a run ends having sent nothing.
    collection: 'automation_runs',
    key: { orgId: 1, automationId: 1, cooldownKey: 1 },
    options: { name: 'cooldown_per_person_post', unique: true, partialFilterExpression: { cooldownKey: { $exists: true } } },
    tenant: true,
  },
  { collection: 'automation_runs', key: { orgId: 1, contactId: 1, status: 1, updatedAt: -1 }, options: { name: 'waiting_by_contact' }, tenant: true },
  { collection: 'automation_runs', key: { orgId: 1, automationId: 1, _id: -1 }, options: { name: 'newest_by_automation' }, tenant: true },
  {
    collection: 'run_steps',
    key: { orgId: 1, runId: 1, nodeId: 1, attempt: 1 },
    options: { name: 'one_send_per_visit', unique: true },
    tenant: true,
  },
  {
    collection: 'automation_versions',
    key: { orgId: 1, automationId: 1, n: 1 },
    options: { name: 'one_per_version', unique: true },
    tenant: true,
  },
]

export function assertTenantIndexes(specs: IndexSpec[]): void {
  for (const spec of specs) {
    if (spec.crossTenant !== undefined && !spec.crossTenant.reason.trim()) {
      throw new Error(`Cross-tenant index ${spec.collection}.${spec.options?.name ?? ''} must give a reason`)
    }
    if (spec.tenant && !spec.crossTenant && Object.keys(spec.key)[0] !== 'orgId') {
      const indexName = spec.options?.name ?? JSON.stringify(spec.key)
      throw new Error(`Tenant index ${spec.collection}.${indexName} must lead with orgId`)
    }
  }
}

/** Creates every registered index. Safe to run on every deploy. Returns the index names. */
/** Indexes replaced by newer ones; dropped on deploy so they stop enforcing old rules. */
export const RETIRED_INDEXES: { collection: string; name: string }[] = [{ collection: 'automation_runs', name: 'once_per_person_per_post' }]

export async function ensureIndexes(db: Db, specs: IndexSpec[] = INDEXES): Promise<string[]> {
  assertTenantIndexes(specs)
  for (const retired of RETIRED_INDEXES) {
    await db
      .collection(retired.collection)
      .dropIndex(retired.name)
      .catch(() => undefined) // already gone, or the collection doesn't exist yet
  }
  const names: string[] = []
  for (const spec of specs) {
    names.push(await db.collection(spec.collection).createIndex(spec.key, spec.options ?? {}))
  }
  return names
}
