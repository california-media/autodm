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
4. `orgId` must come from a verified membership (`requireMember` in `apps/api/src/http/middleware/tenant.ts`), never from request input. API routes receive only `DataAccess` (`forOrg` / `system`); a lint rule blocks raw `.collection()` calls in `apps/`. Background jobs derive it from the connected social account.
5. Collections that are not tenant-owned must be on the `SYSTEM_COLLECTIONS` allow-list and are reached through `systemCollection(db, name)`.
6. ESLint blocks value imports of `mongodb` outside `packages/core/src/db/**`.

## Indexes

`packages/core/src/db/indexes.ts` holds the registry (`INDEXES`):

- `ensureIndexes` creates the registered indexes idempotently. Run it on every deploy: `npm run db:indexes -w @autodm/core`.
- `assertTenantIndexes` refuses any tenant index whose first key isn't `orgId`, unless it is marked `crossTenant: { reason }` (used only for global uniqueness, with the reason written down).

## Collections

| Collection | Owner | Fields | Indexes | Phase |
|---|---|---|---|---|
| `spike_pings` | system | `_id`, `sentAt`, `processedAt \| null`, `createdAt` | TTL 1 day on `createdAt` | 1 (deploy spike only) |
| `user`, `session`, `account`, `verification`, `twoFactor`, `rateLimit` | Better Auth | managed by Better Auth (ObjectId ids) | created by the adapter | 2 |
| `organization` | Better Auth (= workspace) | `name`, `slug`, `timezone`, `trialStartedAt`, `trialEndsAt` (set on creation, 14 days) | `slug` unique (adapter) | 2 |
| `member` | Better Auth | `organizationId`, `userId`, `role` (`owner\|admin\|member`) | adapter | 2 |
| `audit_logs` | tenant | `actorId`, `actorType`, `action`, `target`, `meta`, `createdAt` | `{ orgId: 1, _id: -1 }` | 2 |
| `social_accounts` | tenant | `provider`, `providerAccountId`, `providerScopedId?` (legacy Instagram-login app-scoped id), `providerTokenOwnerId?` (Unified Login: the system user the access was issued to; matched by Meta's deauthorize/deletion), `username`, `displayName`, `avatarUrl`, `status`, `scopes`, `token` (AES-256-GCM `{ keyId, iv, tag, ciphertext }`), `tokenExpiresAt`, `connectedAt`, `connectedBy`, `webhookSubscribed?`, `lastError?` | **unique `{ provider, providerAccountId }` (cross-tenant: one workspace per account)**; `{ orgId, provider }` | 2 |
| `trial_claims` | system | `provider`, `providerAccountId`, `orgId`, `claimedAt` (one free trial per social account, kept after disconnect) | unique `{ provider, providerAccountId }` | 2 |
| `oauth_states` | system | `_id` (random token), `orgId`, `userId`, `provider`, `expiresAt` | TTL on `expiresAt` | 2 |
| `webhook_events` | system | `provider`, `dedupeKey` (`comment:<id>`, `message:<mid>`, `postback:<mid>`, `read:<mid>`), `accountProviderId`, `event` (normalized), `status` (`received\|processed\|ignored\|failed`), `reason?`, `orgId?`, `receivedAt`, `enqueuedAt?` | unique `{ provider, dedupeKey }`; TTL 30 d on `receivedAt` | 3 |
| `comments` | tenant | `accountId`, `postId`, `providerCommentId`, `parentId`, `author { providerUserId, username }`, `text`, `isOwn`, `createdAt`, `receivedAt`, `privateReplySentAt?` + `privateReplyRunId?` (one private reply per comment, claimed atomically) | unique `{ orgId, accountId, providerCommentId }`; `{ orgId, accountId, createdAt: -1 }` | 3 |
| `contacts` | tenant | `accountId`, `provider`, `providerUserId`, `username`, `stage`, `tags`, `source { postId, commentId }`, `firstSeenAt`, `lastSeenAt`, `lastInboundAt?` (opens the 24 h messaging window), `followStatus? { value, checkedAt }`, `optedOut?`, `practiceFollowing?` (practice only) | unique `{ orgId, accountId, providerUserId }` | 3 |
| `social_posts` | tenant | `accountId`, `providerPostId`, `kind`, `caption`, `thumbnailUrl`, `permalink`, `postedAt`, `syncedAt` | unique `{ orgId, accountId, providerPostId }`; `{ orgId, accountId, postedAt: -1 }` | 3 |
| `practice_outbox` | tenant | `accountId`, `kind` (`public_reply\|private_reply\|dm`), `to`, `text`, `quickReplies`, `createdAt` | `{ orgId, accountId, _id: -1 }` | 3 |
| `meta_deletion_requests` | system | `_id` (confirmation code), `userId`, `status`, `createdAt` | — | 3 |
| `automations` | tenant | `accountId`, `name`, `status` (`draft\|active\|paused\|archived`), `form` (the draft, simple mode), `activeVersion`, `publishedHash` (fingerprint of the live form), `trigger { accountId, postScope: 'all' \| providerPostId[], keywords }` (copied from the live version for matching), `stats { runs, completed, skipped, failed }`, `createdBy`, `createdAt`, `updatedAt` | `{ orgId, trigger.accountId, status, createdAt }`; `{ orgId, status, createdAt }` | 4a |
| `automation_versions` | tenant | `automationId`, `n`, `form`, `graph { nodes[], edges[] }` (immutable), `source`, `createdBy`, `createdAt` | unique `{ orgId, automationId, n }` | 4a |
| `automation_runs` | tenant | `automationId`, `version`, `accountId`, `contactId`, `commentId` (platform id, the trigger key), `commentDocId`, `postId`, `status` (`running\|waiting\|completed\|failed\|skipped`), `cursor` (node id), `visits { nodeId: n }`, `steps`, `log [{ nodeId, kind, status, reason?, text?, result?, at }]`, `error?`, `lockedUntil`/`lockToken` (worker lease), `createdAt`, `updatedAt` | **unique `{ orgId, automationId, commentId }`**; **unique `{ orgId, automationId, contactId, postId }`** (once per person per post); `{ orgId, contactId, status, updatedAt: -1 }`; `{ orgId, automationId, _id: -1 }` | 4a |
| `run_steps` | tenant | `runId`, `nodeId`, `attempt` (visit number, for tap loops), `kind`, `status` (`sending\|sent\|failed\|skipped_policy`), `providerRef?`, `reason?` | **unique `{ orgId, runId, nodeId, attempt }`** (send idempotency) | 4a |
| `rate_limits` | system | `_id` (`send:<accountId>:<kind>:<windowStart>`), `count`, `expiresAt` | TTL on `expiresAt` | 4a |
| `dev_mailbox` | system (local only) | `to`, `subject`, `text`, `html`, `links`, `createdAt` | TTL 1 day; `{ to, createdAt }` | 2 |

### Planned (spec §8.2)

- **Product and operations:** `scheduled_jobs`, `conversations`, `messages`, `conversation_notes`, `ai_settings`, `knowledge_docs`, `knowledge_chunks`, `usage_counters`, `ai_calls`, `stats_daily`, `subscriptions`, `invoices`, `locks`, `feature_flags`, `support_access_grants`.

Each row moves into the table above when its phase builds it.
