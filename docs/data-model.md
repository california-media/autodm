# Data model

Database: MongoDB (Atlas in deployed stages; `npm run dev:mongo` locally). Driver: official `mongodb` package. Document shapes are typed in TypeScript and validated with Zod at the edges. The full planned model is in spec §8.2. This page tracks what exists.

## Tenant isolation (mandatory)

MongoDB has no row-level security, so isolation is enforced in code. Every rule below is covered by tests in `packages/core/src/db/tenant.test.ts`.

1. Every tenant-owned document has `orgId: ObjectId`.
2. Tenant data is only reachable through `forOrg(db, orgId).collection(name)`:
   - Every filter gets `orgId` injected.
   - Inserts are stamped with `orgId`.
   - Aggregations start with `{ $match: { orgId } }`.
   - Upserts inherit `orgId` from the filter.
3. The scoped collection **throws `TenantViolationError`** when:
   - a filter mentions `orgId` anywhere (including inside `$or`/`$and`/`$nor` and dotted paths);
   - an update touches `orgId` (`$set`, `$unset`, `$rename` into it, any operator), or is a replacement-style update;
   - an insert carries its own `orgId`;
   - a pipeline uses `$lookup`, `$graphLookup`, `$unionWith`, `$out` or `$merge` (cross-collection reads and writes need a vetted helper).
4. `orgId` must come from a verified membership (Phase 2: `requireMember`), never from request input. Background jobs derive it from the connected social account.
5. Collections that are not tenant-owned must be on the `SYSTEM_COLLECTIONS` allow-list and are reached through `systemCollection(db, name)`.
6. ESLint blocks value imports of `mongodb` outside `packages/core/src/db/**`.

## Indexes

`packages/core/src/db/indexes.ts` holds the registry (`INDEXES`):

- `ensureIndexes` creates the registered indexes idempotently. Run it on every deploy: `npm run db:indexes -w @autodm/core`.
- `assertTenantIndexes` refuses any tenant index whose first key isn't `orgId`.

## Collections

| Collection | Owner | Fields | Indexes | Phase |
|---|---|---|---|---|
| `spike_pings` | system | `_id`, `sentAt`, `processedAt \| null`, `createdAt` | TTL 1 day on `createdAt` | 1 (deploy spike only) |

### Planned (spec §8.2)

- **Better Auth:** `user`, `session`, `account`, `verification`, `organization`, `member`, `invitation`, `twoFactor`.
- **Product and operations:** `social_accounts`, `trial_claims`, `social_posts`, `automations`, `automation_versions`, `automation_runs`, `run_steps`, `webhook_events`, `scheduled_jobs`, `comments`, `contacts`, `conversations`, `messages`, `conversation_notes`, `ai_settings`, `knowledge_docs`, `knowledge_chunks`, `usage_counters`, `ai_calls`, `stats_daily`, `subscriptions`, `invoices`, `audit_logs`, `rate_limits`, `locks`, `feature_flags`, `support_access_grants`.

Each row moves into the table above when its phase builds it.
