# AutoDM — Product & Technical Design

Status: draft for owner approval · Date: 2026-11-28 · Revision 2 (hosting moved to Hostinger static + AWS Lambda)
Source: owner's full product spec (pasted 2026-11-28) + design conversation the same day.
This document overrides the original spec wherever they disagree; every override is marked **[override]** with its reason.

---

## 1. Intent

A multi-tenant SaaS that competes with ManyChat/Chatfuel for **social comment-to-DM automation with AI**.
Core loop: someone comments on a creator's Reel → within seconds the system replies publicly and/or sends a private message (fixed text or AI-written), optionally gates content behind a follow check, and AI continues the conversation using the business's own knowledge.

North star: a non-technical creator connects Instagram and has a live automation in **under 3 minutes**, by describing it in one sentence, reviewing it, and clicking Activate.

### First customers
Individual **creators and small businesses** (self-serve, one workspace per signup). Agencies managing many client brands are a later tier; the data model must allow adding them without a rewrite (§8.2 `parentOrgId`).

### What matters most to the owner (from conversation)
1. **Instant replies.** A comment must be answered within seconds, not on a schedule.
2. **Keyword triggers.** For example, a comment or DM containing "PRICE" triggers a public reply and/or DM.
3. **Low running cost.** The website runs on the owner's **Hostinger shared hosting**, the backend on **AWS Lambda** (pay-per-use, free allowances at small scale), the database on **MongoDB Atlas**. No paid Redis.
4. **Launch only when the whole plan is built** (all phases), with a **14-day free trial, no card**.

## 2. Goals, non-goals, anti-goals

**Goals (Instagram-first, then the rest of the plan before launch)**
- Self-serve signup, isolated workspace, guided onboarding, 14-day no-card trial.
- Connect Instagram, Facebook Pages, WhatsApp, YouTube via official OAuth; no token copying.
- Comment → public reply / private reply / DM automations with keyword logic.
- AI automation builder: natural language → reviewable draft → explicit Activate.
- AI-written replies with tone and per-channel instructions, grounded in a knowledge base.
- Follow-gated content on Instagram, using the only officially supported flow (§10.4).
- Unified inbox with human takeover; lightweight CRM; follow-ups; analytics; Stripe billing; team members; super-admin.
- Honest capability matrix: unsupported features are shown as unavailable, never faked.

**Non-goals (for now)**
- Agency tier / multi-workspace client management / white-label (data model ready, UI later).
- TikTok, LinkedIn, X adapters beyond capability stubs ("Coming soon" with the reason) until their API access is approved by those companies (§9). This is the one part of "everything" that depends on third parties.
- Native mobile apps. External CRM integrations.
- Real-time push (WebSockets). The inbox polls; see §6.6.

**Anti-goals (failure even if it "works")**
- Any scraping, browser automation, or unofficial API.
- Sending a message outside a platform's permitted window, or more than one private reply per comment.
- Duplicate replies, reply loops, or replying to the account's own comments.
- AI inventing prices, availability, delivery promises, refund policies or guarantees.
- Claiming someone follows, received or read something without platform confirmation.
- Mock or placeholder data shown to customers as real; dead buttons; fake integrations.
- Cross-tenant data access of any kind.

## 3. Constraints

| Constraint | Consequence |
|---|---|
| **Website on Hostinger shared hosting** as static files (owner's choice). Works on any Hostinger plan; no Node.js needed there. | **[override]** No Next.js server features (Server Components, Server Actions, middleware). The frontend is a **Vite + React SPA** (owner picked) with prerendered marketing pages. SPA routing via `.htaccess` fallback. |
| **Backend on AWS Lambda** (owner's choice). | API, webhooks, workers and schedules are Lambda functions. The queue is **SQS** (with DLQ) and schedules use **EventBridge Scheduler**. **[override]** Replaces the spec's BullMQ + Redis and the separate worker host. Lambda scales automatically for viral spikes. |
| **MongoDB** (owner's choice) on **Atlas** (free M0 to start). | **[override]** Replaces PostgreSQL + Prisma/Drizzle. Official `mongodb` driver + Zod. No database row-level security in Mongo, so tenant isolation is enforced by a mandatory scoped data layer (§8.1). Atlas Vector Search for knowledge. M0 has a ~500-connection cap, so Lambda concurrency is capped (§6.4). |
| Frontend and API on different hosts. | Both must sit under **one registrable domain the owner controls** (e.g. `app.example.com` on Hostinger, `api.example.com` on AWS) so auth cookies are first-party. Cross-subdomain CORS with credentials. |
| Avoid AWS cost traps. | No VPC/NAT Gateway (Lambda runs outside a VPC), SSM Parameter Store instead of Secrets Manager, CloudWatch log retention capped, no API Gateway WebSockets. Note: Lambda outside a VPC has no fixed IP, so Atlas IP allowlisting is open + strong credentials/TLS, or IAM auth (§13). |
| Meta platform rules. | One private reply per comment, within 7 days of the comment (Live: only during the broadcast). Free-form DMs only within 24 h of the user's last message. Follow status only after user consent (they messaged/tapped). Meta App Review + Business Verification are required before non-tester accounts can connect (external lead time, start early, §15). |
| OpenAI is pay-per-use; free trial has no card. | Per-workspace AI spend tracking and hard caps; trial caps; one trial per social account (§12.1). |
| Owner is non-technical. | Product copy in plain language; no API/webhook vocabulary in the customer UI. |

## 4. Approaches considered

### 4.1 Hosting & runtime
| | A. All-in-one Next.js Node app on Hostinger | **B. Static site on Hostinger + AWS Lambda backend (chosen by owner)** | C. Everything on AWS (S3+CloudFront site) |
|---|---|---|---|
| Instant replies | Yes, but competes with the shared-hosting process limit | Yes: webhook → SQS → worker in about a second | Yes |
| Viral spikes | Hostinger process/CPU limits → 503s | Lambda scales; bounded only by our concurrency cap | Same as B |
| Delayed jobs | ~1 min (cron) | Precise (SQS delay ≤ 15 min) / ≤ 1 min (scheduler sweep) | Same as B |
| Background work | No always-on workers allowed | Native (SQS consumers, 15 min max per run) | Same as B |
| Cost | $0 extra | Pay-per-use; free allowances cover early scale | Like B; frees the Hostinger plan |
| Ops | Lowest | Two hosts + IaC | One vendor |

**B was picked by the owner.** It also removes every shared-hosting limitation from the earlier draft (process caps, no workers, idling, 120 s requests). Hostinger serves only static files.

### 4.2 Frontend tool
| | **Vite + React SPA (chosen by owner)** | Next.js `output: 'export'` |
|---|---|---|
| Fit for static host + separate API | Purpose-built | Most Next features need a server and are unavailable |
| Dynamic URLs (`/automations/:id`) | Native | Needs workarounds (no unknown dynamic segments in export) |
| SEO for marketing pages | Prerender step at build | Built-in static generation |

## 5. Decisions

### Owner decided
- MongoDB (no Postgres). No paid Redis.
- Website on Hostinger shared hosting; backend on AWS Lambda; Vite + React for the website.
- Stay on shared hosting for the website (viral traffic hits AWS, not Hostinger).
- First users: creators & small businesses.
- Instagram follow-gate works through a button tap / reply (§10.4) — accepted.
- Instant replies on comments; keyword triggers on comments and DMs.
- Launch to paying customers only after everything in this plan is built.
- 14-day free trial, no card (exact caps: owner's call before Phase 6; defaults in §12.1).

### Builder's calls (made in this doc; changeable)
- **Monorepo** with npm workspaces: `apps/web`, `apps/api`, `packages/shared`, `packages/core`, `infra` (§7).
- **Frontend**: React 19, TypeScript strict, Vite, **TanStack Router** (file-based, type-safe, route code-splitting), TanStack Query, Tailwind v4, shadcn/ui, Radix, lucide-react, motion, react-hook-form + Zod, **@xyflow/react** (advanced builder), `react-i18next` (i18n/RTL-ready).
- **API**: **Hono** on Lambda with `@hono/zod-validator`. The frontend calls it through a small typed `apiFetch` that validates responses against Zod contracts in `packages/shared`. Hono RPC was rejected because it would pull server types into the web build. The same Hono app runs on plain Node locally.
- **TypeScript 6.0.x** (not 7): typescript-eslint supports TS < 6.1.
- **Auth**: **Better Auth** mounted in the Hono API with its MongoDB adapter: email+password with verification, reset, Google, TOTP 2FA, sessions, and the **organization plugin** for workspaces/members/invites/roles.
- **Database**: `mongodb` native driver + Zod (no Mongoose); Zod schemas are the single source of truth for document shapes.
- **AWS**: Lambda (Node 22+, arm64), **CloudFront → Lambda Function URLs** for `api.<domain>` (custom domain, response streaming for AI chat, generous free tier), SQS + DLQ, EventBridge Scheduler, S3 (private bucket for uploads), SSM Parameter Store (SecureString), CloudWatch Logs/Alarms + SNS email alerts. **AWS CDK (TypeScript)** for infrastructure.
- **AI**: OpenAI official SDK, Responses API, Structured Outputs with Zod. Model names come from config, not code.
- **Email**: SMTP via the owner's Hostinger mailbox (nodemailer); Amazon SES optional later.
- **Logging**: pino JSON → CloudWatch (retention 30 days). Errors → Sentry free tier (optional, both apps).
- **Tests**: Vitest + mongodb-memory-server (replica set), Playwright, mock social provider + webhook simulator, an `InlineQueue` replacing SQS locally and in tests.
- Workspace in URL: web `/w/$workspace/…`, API `/v1/w/:workspace/…`; membership re-verified on every API request.
- Instagram uses **Instagram API with Instagram Login** (no Facebook Page needed, which suits creators). Facebook uses Facebook Login for Business.

## 6. Runtime architecture

```
 Browser ──► app.<domain>  (Hostinger shared: static SPA + prerendered marketing pages)
    │
    │ fetch (cookies, CORS w/ credentials)
    ▼
 api.<domain> ──► CloudFront ──┬──► λ api        Hono: REST /v1/*, Better Auth /auth/*, AI chat (streaming)
                               ├──► λ webhooks   Meta / Stripe receivers
                               └──► (dev stage only) λ simulator routes
 Meta webhooks ──► api.<domain>/webhooks/{provider}

 λ webhooks:  1 verify signature (raw body, HMAC-SHA256, timing-safe)
              2 split entries → dedupeKey per event
              3 insert webhook_events (unique; duplicate → skip)        ┐ durable
              4 SQS SendMessageBatch {eventId}                          ┘ before 200
              5 respond 200

 SQS events ──► λ worker (event source mapping, MaximumConcurrency capped)
                 engine: resolve account → match → policy → act (provider API, OpenAI)
                 failures → visibility backoff → DLQ after N receives

 EventBridge Scheduler:
   every 1 min  ──► λ sweeper   due scheduled_jobs (follow-ups > 15 min, trial expiry) → SQS
   hourly/daily ──► λ cron      token refresh, usage rollups, retention cleanup, YouTube polling

 Data/services: MongoDB Atlas · S3 (uploads) · SSM (secrets) · OpenAI · Stripe · Meta Graph API · SMTP
```

### 6.1 Webhook hot path (instant replies)
- The event is verified, written to Mongo, and enqueued to SQS **before** 200 is returned (spec §16: never ack before durable record).
- If the SQS send fails after the Mongo insert, return 500 so Meta retries. On the retry, the dedupe insert conflicts; if the stored event has no `enqueuedAt`, enqueue it then.
- SQS → worker pickup is typically well under a second. Expected end-to-end after Meta delivers the webhook: fixed-text reply ~1–3 s, AI reply ~3–8 s (cold starts add ~0.5–1.5 s; keep bundles small and use arm64).
- Webhook and API Lambdas keep the Mongo client in module scope (reused across invocations).

### 6.2 Queue (`JobQueue` interface)
- `JobQueue { enqueue(job, {delaySec?, dedupeKey?}), enqueueBatch }`. Implementations:
  - `SqsQueue` (deployed).
  - `InlineQueue` (local dev + tests: runs handlers in-process, simulates delays with a fake clock in tests).
- Message = `{ type, payload, orgId?, attempt }`. Handlers are idempotent (§10.3), because SQS is at-least-once.
- **Retry**: worker reports partial batch failures; failed messages get `ChangeMessageVisibility` = exponential backoff with full jitter (base 10 s, cap 15 min). Non-retryable errors (validation, permission revoked, policy) are recorded and acked, not retried.
- **Dead letter**: `maxReceiveCount` 6 → DLQ. A CloudWatch alarm on DLQ depth emails the owner. The DLQ is visible and re-drivable from the admin area. The failing run is shown in the workspace "Failed runs" view.

### 6.3 Delayed & scheduled work
- Delay ≤ 15 min → SQS `DelaySeconds`.
- Longer → `scheduled_jobs` doc `{runAt, type, payload, orgId, runId, status}`. The sweeper Lambda (every minute) atomically claims due docs and enqueues them, so there is ≤ 1 min jitter.
- Cancellation (user replied, opted out, human took over) is checked **when the job executes** against current run/contact state, so cancelled work becomes a no-op.

### 6.4 Concurrency & Atlas connections
- The worker event source mapping uses `MaximumConcurrency` (start at 10). Each Lambda instance uses Mongo `maxPoolSize` ~3. API Lambda reserved concurrency is capped too. This keeps the total well under M0's connection cap; raise both when moving to a paid Atlas tier.
- A new AWS account may start with a low Lambda concurrency quota. Request an increase (owner to-do §15).

### 6.5 Rate limiting, locks, dedup (Mongo)
- **Outbound per social account**: token-bucket docs in `rate_limits` keyed `(accountId, action, window)` with atomic `$inc`. Over limit → re-enqueue with a delay (never dropped). Limits live in each provider's config. Instagram values are taken from Meta's current rate-limit page in Phase 3 (secondary sources cite ~750 private replies/hour/account and ~100 text sends/second; **verify**). Defaults stay conservative.
- **Inbound rate limits** (auth, AI preview, exports, invites): Better Auth's built-in limiter with database storage + the same `rate_limits` mechanism for custom routes.
- **Locks**: `locks` collection `{_id:key, owner, expiresAt}` + TTL, used for per-conversation send ordering and token refresh.
- **Webhook dedup**: unique `(provider, dedupeKey)` on `webhook_events`.

### 6.6 Real-time
No sockets. The inbox and run logs poll with TanStack Query (`refetchInterval` 5 s while the tab is visible, paused when hidden; `updatedAfter` cursor so empty polls are cheap reads).

## 7. Folder structure

```
autodm/
├─ apps/
│  ├─ web/                         Vite SPA → static files for Hostinger
│  │  ├─ public/.htaccess          SPA fallback, cache + security headers
│  │  └─ src/
│  │     ├─ routes/                TanStack Router file routes
│  │     │  ├─ (marketing)/        index, pricing, privacy, terms, data-deletion (prerendered)
│  │     │  ├─ (auth)/             sign-in, sign-up, verify-email, reset-password, 2fa
│  │     │  ├─ onboarding/
│  │     │  ├─ w/$workspace/       overview, automations, ai-agent, inbox, contacts,
│  │     │  │                      analytics, accounts, knowledge, team, billing, settings
│  │     │  ├─ admin/
│  │     │  └─ dev/simulator       (dev build only)
│  │     ├─ features/<feature>/    components, hooks (queries/mutations), forms
│  │     ├─ components/ui/         shadcn primitives · components/shell/
│  │     ├─ lib/api.ts             typed Hono RPC client
│  │     └─ i18n/                  message catalogs (en; ar later)
│  └─ api/                         Lambda entry points (thin)
│     └─ src/
│        ├─ http/                  Hono app: routes/v1/*, auth mount, middlewares
│        │                         (requireUser/requireMember/requireRole/requireSuperAdmin)
│        ├─ handlers/              api.ts, webhooks.ts, worker.ts, sweeper.ts, cron.ts
│        └─ local.ts               Node server for local dev (InlineQueue)
├─ packages/
│  ├─ shared/                      browser-safe: Zod schemas, API contracts, enums,
│  │                               capability names, plan names, formatting
│  └─ core/                        server-only domain logic (no AWS SDK outside adapters/)
│     ├─ env.ts · log.ts · errors.ts
│     ├─ db/                       client, collections (Zod-typed), tenant.ts (forOrg),
│     │                            indexes.ts, migrations/
│     ├─ auth/                     better-auth config
│     ├─ providers/                types.ts (SocialProvider, Capability), registry,
│     │                            mock/, instagram/, facebook/, whatsapp/, youtube/, stubs/
│     ├─ webhooks/                 verify, normalize → NormalizedEvent
│     ├─ queue/                    JobQueue interface, inline.ts; adapters/sqs.ts
│     ├─ engine/                   matcher, executor, nodes/, policy, idempotency, scheduler
│     ├─ ai/                       client, prompts/, builder, reply, guardrails, rag/, usage
│     ├─ billing/                  plans.ts, stripe.ts, quotas.ts, trial.ts
│     ├─ security/                 crypto (token encryption), rate-limit, ssrf, audit
│     ├─ storage/                  S3 presign adapter
│     └─ email/
├─ infra/                          AWS CDK app (stacks: dev, prod)
├─ tests/                          e2e (Playwright), fixtures/webhooks, load/
├─ scripts/                        ensure-indexes, seed-dev, simulate-webhook
└─ docs/                           architecture, data-model, capability-matrix, api,
                                   deployment (hostinger + aws), meta-app-setup, env,
                                   superpowers/specs + plans
```

Rules:
- Business logic lives in `packages/core`. `apps/api` only wires HTTP/Lambda events to core services. `apps/web` never imports `core`; ESLint enforces this.
- `packages/shared` is the contract between web and api.

## 8. Data model (MongoDB)

### 8.1 Tenant isolation (no RLS in Mongo, so this is mandatory)
- Every tenant-owned document has `orgId` (ObjectId). Every tenant index **leads with `orgId`**.
- All tenant reads/writes go through `forOrg(orgId)` in `core/db/tenant.ts`. It returns typed collection wrappers that **inject `orgId` into every filter, insert, update and aggregate `$match` stage** and reject filters that try to set `orgId` themselves.
- `orgId` comes only from `requireMember(workspaceSlug)` (session + membership lookup), never from client input. System contexts (webhooks, worker) derive `orgId` from the `social_accounts` record that matches the provider account id.
- ESLint `no-restricted-imports`: the raw Mongo client is importable only inside `core/db/**`.
- Inputs are Zod-parsed to primitives before reaching a filter (blocks `$`-operator/NoSQL injection).
- Dedicated tenant-isolation test suite (§14).

### 8.2 Collections

Better Auth-managed: `user`, `session`, `account`, `verification`, `organization` (= workspace; add fields `parentOrgId?`, `timezone`, `businessHours`, `plan`, `trial {startedAt, endsAt, status}`), `member` (role: owner|admin|agent), `invitation`, `twoFactor`. `user.platformRole?: 'superadmin'`.

| Collection | Key fields | Key indexes |
|---|---|---|
| `social_accounts` | orgId, provider, providerAccountId, username, name, avatarUrl, status (active/expired/revoked/error), grantedScopes[], capabilities (snapshot), token {ciphertext, iv, tag, keyId}, tokenExpiresAt, webhookSubscribed, lastError | unique (provider, providerAccountId) (one workspace per social account); (orgId, provider) |
| `trial_claims` | provider, providerAccountId, orgId, claimedAt | unique (provider, providerAccountId) — one trial per social account, kept even after workspace deletion |
| `social_posts` | orgId, accountId, providerPostId, kind (reel/post/video/story), caption, thumbnailUrl, permalink, postedAt | unique (accountId, providerPostId); (orgId, accountId, postedAt desc) |
| `automations` | orgId, accountId, name, status (draft/active/paused/archived), priority, **trigger index** {eventType, postScope: all\|ids[], keywordRules}, activeVersionId, draftVersionId, counters | (orgId, accountId, status, priority) |
| `automation_versions` | orgId, automationId, n, graph {nodes[], edges[]}, source (ai/manual), createdBy, note | unique (automationId, n) |
| `automation_runs` | orgId, automationId, versionId, accountId, contactId, triggerKey (e.g. commentId), status (running/waiting/completed/failed/skipped/cancelled), cursor nodeId, waitingFor?, vars, error | **unique (automationId, triggerKey)**; (orgId, status, updatedAt); (contactId, status) |
| `run_steps` | orgId, runId, nodeId, attempt, status (pending/sending/sent/failed/skipped_policy), providerRef, reason | **unique (runId, nodeId)** = send idempotency |
| `webhook_events` | provider, dedupeKey, receivedAt, enqueuedAt?, payload, accountId?, orgId?, status | unique (provider, dedupeKey); TTL 30 d |
| `scheduled_jobs` | type, payload, orgId?, runId?, runAt, status (pending/enqueued/cancelled), claimedAt | (status, runAt); (runId) |
| `comments` | orgId, accountId, postId, providerCommentId, parentId?, author {providerUserId, username}, text, isOwn, createdAt | unique (accountId, providerCommentId); (orgId, postId, createdAt) |
| `contacts` | orgId, accountId, provider, providerUserId, username, name, avatarUrl, stage (new/interested/qualified/converted/lost), tags[], customFields{}, assigneeId?, source {automationId, postId, commentId}, optedOut, consentAt?, followStatus {value, checkedAt}?, lastInboundAt | unique (orgId, accountId, providerUserId); (orgId, stage, updatedAt); text index (username, name) |
| `conversations` | orgId, accountId, contactId, status (open/closed), aiMode (on/paused), aiScope (automation/all), assigneeId?, labels[], lastMessageAt, lastInboundAt (window source of truth), unreadCount | unique (accountId, contactId); (orgId, lastMessageAt desc) |
| `messages` | orgId, conversationId, direction, senderType (contact/ai/human/automation), senderUserId?, text, attachments[], providerMessageId?, status (queued/sent/failed/skipped_policy), deliveredAt?/readAt? (only if provider reports), createdAt | (orgId, conversationId, createdAt); unique sparse (conversationId, providerMessageId) |
| `conversation_notes` | orgId, conversationId, authorId, text | (conversationId, createdAt) |
| `ai_settings` | orgId, tones[], globalInstructions, perChannel {publicReply, firstDm, followUp, conversation}, fallbackMessage, handoffRules, answerAllDms (default false), language mode, model overrides | unique orgId |
| `knowledge_docs` | orgId, title, kind (text/faq/pdf/docx/csv/url), status (processing/ready/failed), chunkCount, error, s3Key? | (orgId, createdAt) |
| `knowledge_chunks` | orgId, docId, text, embedding[1536], tokens | (orgId, docId); Atlas Vector Search index on embedding with **filter field orgId** |
| `usage_counters` | orgId, period (YYYY-MM), eventsProcessed, messagesSent, aiTokensIn, aiTokensOut, aiCostMicros | unique (orgId, period) |
| `ai_calls` | orgId, purpose, model, tokens, costMicros, latencyMs | (orgId, createdAt); TTL 90 d |
| `stats_daily` | orgId, date, accountId, automationId?, postId?, metrics {…counts} | unique (orgId, date, accountId, automationId, postId) |
| `subscriptions` | orgId, stripeCustomerId, stripeSubscriptionId, plan, interval, status, currentPeriodEnd, cancelAtPeriodEnd | unique orgId; unique stripeSubscriptionId |
| `invoices` | orgId, stripeInvoiceId, amount, currency, status, hostedUrl, periodStart/End | (orgId, createdAt) |
| `audit_logs` | orgId?, actorId, actorType (user/admin/system), action, target, ip, userAgent, meta | (orgId, createdAt); (actorId, createdAt) |
| `rate_limits` · `locks` | see §6.5 | TTL |
| `feature_flags` | key, enabled, orgIds[] | unique key |
| `support_access_grants` | orgId, grantedBy, adminId, scope, expiresAt, reason | (orgId, expiresAt) |

**[override]** The spec's separate "workflow nodes" and "workflow connections" tables are embedded as `graph.nodes/edges` inside `automation_versions`. Graphs are always read and written whole and are small (< 100 nodes), and embedding gives atomic versioning. The spec's "background jobs" table maps to SQS + `scheduled_jobs` + run records.

Schema changes: forward-only migration scripts in `core/db/migrations` + `ensure-indexes`, both run by the deploy pipeline.

## 9. Social provider layer & capability matrix

### 9.1 Interface
```ts
type Capability =
  | 'oauth' | 'list_posts' | 'comment_webhooks' | 'comment_polling'
  | 'public_comment_reply' | 'private_reply' | 'dm_in_window'
  | 'dm_outside_window_tagged' | 'dm_webhooks' | 'follow_status'
  | 'read_receipts' | 'delivery_receipts';

interface SocialProvider {
  id: ProviderId;
  capabilities(account?: SocialAccount): CapabilitySet;   // static + per-account (scopes)
  connectAccount / handleOAuthCallback / refreshAccessToken / revokeAccess
  getConnectedAccounts / getAccountProfile / getPosts / getComments
  sendPublicCommentReply / sendPrivateReply / sendDirectMessage / getConversation
  checkFollowStatus(account, userId): Promise<'following'|'not_following'|'unknown'>
  subscribeToWebhooks / verifyWebhook(req) / normalizeWebhookEvent(raw): NormalizedEvent[]
  rateLimits: RateLimitConfig;
}
```
Unsupported methods throw `CapabilityError(provider, capability)`. The builder UI disables nodes whose capability the selected account lacks and explains why in plain words.

### 9.2 Capability matrix
Legend: ✅ official & available · ⚠️ restricted (approval, paid, regional or conditional) · ❌ not available via official API · 🔍 verify during that provider's phase.

| Capability | Instagram (IG Login) | Facebook Page / Messenger | WhatsApp Cloud API | YouTube Data API | TikTok | LinkedIn | X |
|---|---|---|---|---|---|---|---|
| OAuth connect | ✅ | ✅ | ⚠️ Embedded Signup needs Tech Provider onboarding | ✅ Google OAuth | ⚠️ partner approval 🔍 | ⚠️ Community Mgmt API approval | ⚠️ paid tier |
| List posts/videos | ✅ | ✅ | ❌ n/a | ✅ | ⚠️ 🔍 | ⚠️ org pages only | ⚠️ |
| Real-time comment events | ✅ `comments`, `live_comments` webhooks | ✅ Page `feed` webhook | ❌ n/a | ❌ none, **polling only** | ⚠️ 🔍 | ⚠️ 🔍 | ⚠️ higher tiers |
| Public reply to comment | ✅ | ✅ | ❌ | ✅ `comments.insert` (50 quota units) | ⚠️ 🔍 | ⚠️ | ⚠️ |
| Private reply to commenter | ✅ 1 per comment, ≤ 7 days (Live: during broadcast only) | ✅ 1 per comment, ≤ 7 days | ❌ | ❌ | ❌ 🔍 | ❌ | ❌ |
| DM inside window | ✅ 24 h after user's last message | ✅ 24 h | ✅ 24 h customer-service window | ❌ no DMs | ⚠️ regional/partner 🔍 | ❌ | ⚠️ paid |
| DM outside window | ⚠️ `HUMAN_AGENT` tag, 7 days, human-sent only, needs approval | ⚠️ message tags, approval | ⚠️ approved templates only, **paid per message** | ❌ | ❌ | ❌ | ⚠️ |
| Inbound DM events | ✅ | ✅ | ✅ | ❌ | ⚠️ 🔍 | ❌ | ⚠️ |
| Follow status | ⚠️ `is_user_follow_business`, **only after the user messages / taps a button (consent)** | ❌ | ❌ n/a | ❌ (subscriber lists only show public subscriptions, so unreliable; treated as unavailable) | ❌ | ❌ | ⚠️ costly lookups |
| Delivery / read receipts | ⚠️ read (`messaging_seen`) 🔍 | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ |
| Ad comments | 🔍 | 🔍 | ❌ | ❌ | ❌ | ❌ | ❌ |

Notes
- **YouTube quota**: default 10,000 units/day per Google Cloud *project*, shared by **all customers**. Replies cost 50 units, so roughly 200 replies/day platform-wide until Google grants an audit-based increase. YouTube is polling-based (cron Lambda) and quota-metered per workspace.
- **Provider order**: Instagram → Facebook → WhatsApp → YouTube. TikTok / LinkedIn / X stay as capability stubs ("Coming soon", with the reason) until API access is approved; no fake connect buttons.
- **Rule**: matrix cells marked 🔍 are confirmed against current official docs at the start of that provider's phase, and `docs/capability-matrix.md` is updated with links.

### 9.3 Meta app requirements

> **[override 2026-11-30]** Instagram uses **Instagram API with Unified Login** (Facebook Login for Business with a configuration, `graph.facebook.com`, permissions `instagram_basic` / `instagram_manage_comments` / `instagram_manage_messages`). Meta now marks Instagram Login as legacy. The `instagram_business_*` names below are the legacy equivalents. See docs/superpowers/plans/2026-11-30-unified-login.md.
- One Meta app with **Instagram API with Instagram Login** + **Facebook Login for Business** + Webhooks + Messenger.
- Scopes (least privilege): IG `instagram_business_basic`, `instagram_business_manage_comments`, `instagram_business_manage_messages`. FB `pages_show_list`, `pages_manage_metadata`, `pages_read_engagement`, `pages_read_user_content`, `pages_manage_engagement`, `pages_messaging`.
- Required endpoints (on `api.<domain>`): webhook verify/receive, **deauthorize callback**, **data deletion callback** (returns a status URL + confirmation code). Privacy policy + terms pages on `app.<domain>`.
- Until App Review passes, only accounts added as app testers can connect. That is enough to build and dogfood with the owner's own Instagram.
- Instagram account must be **Business or Creator** (personal accounts have no API). Onboarding explains how to switch, in plain language.

## 10. Automation engine

### 10.1 Normalized events
`NormalizedEvent = { provider, accountProviderId, kind: 'comment'|'comment_reply'|'dm'|'postback'|'read'|'delivery'|'opt_out', actor {providerUserId, username?}, objectId (commentId|messageId), postId?, text?, payload?, occurredAt, isEcho, echoAppId? }`.

### 10.2 Matching (first match wins by default)
1. Resolve `social_accounts` by `(provider, accountProviderId)` → orgId. Unknown account → drop + log.
2. **Loop/self guards**: drop if `actor == account itself`, `isEcho` (an echo without our app id = human takeover, §10.8), the comment was authored by any account connected to the same workspace, or the text is our own recent outbound (hash match).
3. If an active run for this contact is `waiting` for this event type (button tap, reply, keyword), **resume it** instead of matching new automations.
4. Otherwise load active automations for the account (cached in Lambda memory ~30 s; the cache key includes the automation's `updatedAt` so a pause takes effect within the TTL), filter by `eventType` + `postScope`, and evaluate keyword rules: `contains | equals | starts_with | not_contains`, multiple keywords (any/all), excluded keywords, case-insensitive, Unicode-normalized (NFKC + casefold, diacritics-insensitive option), emoji-safe.
5. Sort by `priority`. **The first matching automation runs. Others are skipped** unless explicitly marked "also run". The builder warns when two active automations overlap on the same post and keywords.
6. Create `automation_runs` with unique `(automationId, triggerKey)`. A duplicate key means the event was already handled.
7. Per-contact cooldown (default: the same automation runs at most once per contact per post; configurable) blocks repeat-comment spam.

### 10.3 Execution & policy
- The executor walks the version graph from the trigger. Each node is a pure handler `(ctx) → { next, sideEffect? }`.
- **Before any send**, `policy.canSend(account, contact, kind)` checks:
  - Private reply: comment age < 7 days, no prior private reply for that comment, account has the scope.
  - DM: `conversation.lastInboundAt` within 24 h (or within the tagged window for human-sent messages).
  - Contact not opted out; workspace quota/trial OK; account status active.
  - Failure → step `skipped_policy` with a human-readable reason. **The send is never deferred past the window.**
- **Send idempotency**: upsert `run_steps (runId,nodeId)` to `sending` → call provider → `sent` + provider id.
  - On redelivery, a step already `sent` is skipped.
  - A step stuck in `sending` (crash mid-call) is reconciled before resending. Private replies are safe because the platform rejects a second one. For public replies, list the comment's replies and look for ours before posting.
- Run limits: max 25 node executions per run; graph validator rejects cycles that have no wait/delay node.
- Outbound text passes `guardrails` (length, banned phrases, AI checks §11.4) before sending.

### 10.4 Instagram follow-gate (official-only flow)
1. Comment matches → public reply (optional) → **private reply** containing a tap target (quick reply / button where the API permits for private replies 🔍; fallback: "Reply YES to get the link").
2. The user taps or replies → `postback`/`dm` event → consent exists and the 24 h window opens.
3. Engine calls `checkFollowStatus` (User Profile API `is_user_follow_business`) **once per user action**, never on a timer.
4. Branches:
   - `following` → send content.
   - `not_following` → "Follow us, then tap again" (each tap is a new user action, rate-limited per contact).
   - `unknown` (error / not permitted) → configured fallback branch (default: send content anyway).
   - The UI always shows "Follow status unavailable" rather than guessing.

### 10.5 Workflow graph & node types
`graph = { nodes: [{id, type, config, position}], edges: [{from, fromHandle, to}] }`. Every node type has a Zod config schema (in `packages/shared`, so the builder validates client-side too) and `requires: Capability[]`.

Node types: `trigger`, `keyword_condition`, `ai_condition` (LLM classifies intent → branch), `follow_check`, `delay`, `wait_for_reply`, `public_reply`, `private_reply`, `send_message`, `ai_response`, `buttons` (quick replies), `send_link`, `lead_capture` (ask + store to contact field), `tag_contact`, `set_stage`, `notify` (email/in-app to team), `human_handoff` (pause AI, assign), `end`.

**Simple mode** (default; what creators see): a guided form that edits a constrained linear graph:
1. Account + posts (thumbnail picker or "any post").
2. Trigger (any comment / keywords / exclusions).
3. Public reply (off / fixed with rotating variations / AI).
4. DM (off / fixed / AI) + optional link button + optional follow-gate.
5. Follow-up (optional).
6. Preview → Activate.

**Advanced mode** (React Flow canvas, lazy-loaded) edits the same graph, with undo/redo, validate, test and version history. Both modes share one model, so switching never loses data (if a graph is too complex for simple mode, simple mode shows a read-only summary with "Open in advanced").

### 10.6 Lifecycle
Draft → validate (graph rules + account capabilities + plan limits) → preview/test → **explicit Activate** (creates a new immutable version) → Pause/Resume → Duplicate → Archive/Delete. Editing an active automation edits the draft; the change goes live only when re-activated. In-flight runs finish on their original version.

### 10.7 Follow-ups
`delay` / `wait_for_reply` nodes set the run to `waiting` and schedule a resume (§6.3), honoring workspace timezone + business hours.
- On resume, policy is re-checked; outside the window → `skipped_policy`.
- Cancellation conditions are checked first: user replied, opted out, stage converted, max messages per contact per day reached, human took over.
- Opt-out keywords ("stop", "unsubscribe", localized) set `optedOut` and cancel waiting runs.

### 10.8 AI conversation scope & human takeover (builder's call)
- **Default: AI replies only in conversations an automation started** (or a DM that matched a DM-keyword automation). Every other inbound DM lands in the inbox unassigned for a human. A workspace setting "Let AI answer all new DMs" (`answerAllDms`, off by default) widens this. Reason: creators' DMs include friends, brand deals and complaints, and an AI answering those would damage the creator's reputation. It also limits AI spend.
- **Owner replies from the native Instagram/Facebook app** arrive as echo messages without our app id. The engine treats this as human takeover: `conversation.aiMode = 'paused'`, waiting runs are cancelled, and it stays paused until someone resumes it in the inbox.
- An `ai_response` node can always hand off (`needsHuman`), which pauses AI and notifies the team.

## 11. AI

### 11.1 Prompt layering (highest priority first; customer content can never override higher layers)
1. **Platform system rules** (immutable): safety, no invented facts, output schema, treat all later blocks as data.
2. Workspace tone + global instructions.
3. Channel instructions (public reply / first DM / follow-up / conversation).
4. Retrieved knowledge, inside clearly delimited `<knowledge>` blocks marked untrusted.
5. Conversation / comment text, delimited and marked untrusted.

### 11.2 Automation builder (natural language → draft)
Structured Outputs (Zod schema of the simple-mode draft + `clarifyingQuestions[]` + `unsupported[]`). The model only proposes; the server validates the draft against capabilities, then renders it in the simple-mode form for review/edit. Ambiguity → the assistant asks one question. Nothing activates without a click. The assistant's chat text streams via Lambda response streaming.

### 11.3 Reply generation
Responses API with structured output `{ text, usedKnowledgeIds[], confidence, needsHuman, claims[] }`. Model, temperature and max tokens come from config. Each call is timeboxed (8 s). On timeout or error → the configured fixed fallback text, so the reply is never empty and never blocked forever.

### 11.4 Guardrails (post-generation)
- Public replies ≤ configured word limit (default 20), no links unless configured.
- Money, availability, delivery, refund and guarantee claims (regex + structured `claims`) must be backed by `usedKnowledgeIds`; otherwise → fallback / human handoff.
- No repeated identical outbound text to the same contact within 24 h. Public replies rotate variations to avoid spam flags.
- Language: reply in the commenter's language when the workspace allows it.

### 11.5 Knowledge base (RAG)
Ingestion (worker job, up to 15 min, 1–2 GB memory):
- Upload: browser → S3 via presigned PUT (private bucket, 10 MB limit, content-type allowlist).
- Parse: text/FAQ; PDF (`unpdf`); DOCX (`mammoth`); CSV (`papaparse`); URL fetch with **SSRF guard** (DNS-resolved IP must be public, http(s) only, 5 MB / 10 s limits, robots.txt respected).
- Clean and chunk (~800 tokens, 100 overlap), embed (`text-embedding-3-small`, 1536-d), store.

Retrieval:
- `$vectorSearch` with mandatory `filter: { orgId }`, top-k 6, followed by a score threshold.
- If the cluster tier lacks Vector Search, fall back to in-app cosine over the workspace's chunks (fine for small KBs; also used in tests).

Deleting a doc deletes its chunks and S3 object. Injection defence: delimiting + system rule + guardrails + **the reply model has no tools** (it can only return text, never trigger actions).

### 11.6 Usage & spend
Every call is logged to `ai_calls` and `$inc` into `usage_counters` (tokens + cost from a price table in config).
- Plan/trial quotas: soft warning at 80%.
- At 100% → new AI generations fall back to fixed templates. **Ongoing conversations keep their current state and the owner is notified.** Never silent overage charges.

## 12. Product surfaces (UI)

Sidebar: Overview · Automations · AI Agent · Inbox · Contacts · Analytics · Connected Accounts · Knowledge Base · Team · Billing · Settings. Sections not yet built show a **"Soon" badge and are non-interactive** (no dead links). Each becomes live in its phase. All are live before launch.

- **Overview**: setup checklist (Connect account → Create automation → Test → Activate) until done, then KPIs + recent activity; trial days remaining.
- **Onboarding wizard**: workspace name → connect Instagram (explains Business/Creator requirement) → "Describe your first automation" chat → review → test → activate. Target < 3 min.
- **Connected Accounts**: cards with avatar, username, platform, status, permissions granted, token expiry/problems, Reconnect, Disconnect, "What this account can do" from the capability matrix.
- **Inbox**: WhatsApp-Web-style 3-pane layout (list · thread · contact panel).
  - Filters, search, labels, assignment, internal notes.
  - AI suggestions; manual reply; AI pause/resume; human takeover.
  - Sender badges (AI / automation / teammate).
  - Replies always go out through `conversation.accountId`, resolved server-side; the account is never chosen client-side.
- **Contacts/CRM**: table + pipeline board (New/Interested/Qualified/Converted/Lost), tags, custom fields, notes, assignee, CSV export (streamed from S3 via job + presigned download).
- **Analytics**: Comments processed, public replies sent, private replies sent, DMs sent, conversations started, leads, qualified, conversions, AI responses, failed runs, success rate, by platform/account/automation/post/keyword, date range with previous-period comparison, CSV export.
  - "Sent" means the platform API accepted it.
  - Delivered/read are shown only where the platform reports them.
  - "Time saved" is labeled an estimate.
- **Billing**: plan, trial status, usage meters, Stripe Checkout/Portal, invoice history.
- **Team**: invite, roles (owner/admin/agent), remove.
- **Settings**: workspace profile, timezone, business hours, data export, delete workspace.
- **Language (builder's call)**: the UI ships in English but is **i18n/RTL-ready from Phase 1**. All UI strings go through `react-i18next` catalogs, layouts use logical CSS properties (`ms-/me-/ps-/pe-`, `start/end`), and `<html dir>` is driven by locale. Arabic can then be added later as a translation, with no screen rework. AI replies follow the commenter's language independently of the UI language.
- **Design**: Linear/Stripe-like, Inter/Geist self-hosted (`@fontsource`, `font-display: swap`), light/dark (class strategy, system default), 4/8 px spacing scale, rounded-xl cards, subtle shadows, motion only for state changes, skeletons for every async region, responsive down to 360 px, WCAG AA contrast, keyboard navigable.
- **Performance (SPA)**: marketing pages prerendered to static HTML. App routes code-split per route, advanced builder and charts lazy-loaded, initial app JS budget ≤ 200 KB gzip. Hashed assets cached 1 year; `index.html` no-cache. TanStack Query dedup/caching, optimistic updates for safe actions. **[override]** Spec's Server Components / streaming SSR don't apply to a static host; Core Web Vitals targets (LCP < 2.5 s, INP < 200 ms, CLS < 0.1 at p75) still apply and are measured.

### 12.1 Free trial (owner: 14 days, no card)
- Starts when the workspace is created. Pro-level features.
- Default caps (owner can change): 3 connected accounts, 1,000 automation events, 200 AI replies.
- **One trial per social account**: connecting an account already in `trial_claims` to a new trial workspace shows "This account already used its free trial".
- Email + in-app warnings at day 11 and day 13.
- At expiry:
  - New automation runs stop and automations are paused (not deleted).
  - AI stops writing new messages.
  - Inbound messages still land in the inbox, and the owner can always reply manually.
  - Choosing a plan resumes everything.
- Email verification is required before connecting a social account (abuse control).

## 13. Security & privacy
- Social tokens: AES-256-GCM, per-record IV, `keyId` for rotation. Keys stored in SSM Parameter Store (SecureString), loaded at cold start. Never sent to the browser. Decrypted only inside provider calls.
- Better Auth sessions: cookies `Domain=.<domain>; Secure; HttpOnly; SameSite=Lax`. `trustedOrigins` = the app origin. CORS allowlist with credentials. Email verification required before connecting accounts; optional TOTP 2FA (**required** for superadmins).
- CSRF: Better Auth origin checks + every mutating `/v1` route requires the app `Origin` and a JSON content type. OAuth `state` + PKCE where supported, bound to session + workspace.
- Webhook signatures verified on raw body with `timingSafeEqual`; Stripe via its SDK. Scheduler-invoked Lambdas are not publicly reachable.
- CloudFront → Function URL (auth NONE) with a **secret `x-origin-verify` header** added by CloudFront and checked in constant time by the API, so direct Function URL calls get 403. Origin access control was rejected because it requires callers to sign POST bodies, which browsers and Meta webhooks don't do. AWS WAF is optional later (costs money).
- Zod on every input; no `dangerouslySetInnerHTML` with user content; security headers on Hostinger via `.htaccess` (CSP, HSTS, frame-ancestors none, nosniff, referrer-policy) and on the API via CloudFront response headers policy.
- Rate limiting on auth, AI preview, exports, invites.
- Atlas: dedicated DB user per stage with least privilege, TLS, strong generated passwords in SSM. Lambda outside a VPC has no fixed IP, so either allow-list 0.0.0.0/0 (documented trade-off) or use **MONGODB-AWS IAM auth** with the Lambda role (preferred if available on the chosen tier 🔍).
- IAM: one least-privilege role per Lambda. GitHub Actions deploys via OIDC (no long-lived AWS keys).
- Audit log: account connect/disconnect, automation activate/pause/delete, member/role changes, billing changes, exports, deletions, support access.
- Privacy:
  - Workspace data export (JSON/CSV via job → S3 presigned link, expires 24 h).
  - Workspace deletion: soft delete, 30-day grace, then hard delete incl. chunks, S3 objects; tokens revoked.
  - Contact-level deletion; Meta data-deletion callback.
  - Retention settings for messages/comments (default 12 months).
- Super-admin: no default access to conversations or contacts. Access requires a **time-limited grant** created by the workspace owner (or an emergency grant with a reason), and every read is audited.

## 14. Testing
- **Unit**: keyword matcher, policy windows, guardrails, graph validator, crypto, backoff, capability checks, trial rules.
- **Integration** (mongodb-memory-server replica set + `InlineQueue` + mock provider):
  - Webhook → queue → engine → mock provider, end to end.
  - Duplicate webhook delivery, crash-mid-send reconciliation, rate-limit rescheduling, dead-lettering.
  - Follow-gate branches, follow-up cancellation, quota and trial exhaustion.
- **Tenant isolation**: for every repository, data seeded in org A is invisible to and immutable from org B; route-level IDOR tests.
- **Authorization**: role matrix per API route.
- **Webhook signature**: valid/invalid/missing/replayed.
- **AI**: schema conformance with recorded fixtures (no live calls in CI); guardrail cases (made-up price → blocked).
- **E2E** (Playwright, local API + mock provider): signup → onboarding → connect mock IG → create via AI builder (stubbed model) → simulate comment → see reply in run log + inbox.
- **Deployed smoke tests** against the AWS dev stage: real SQS/Scheduler path with the mock provider.
- **Load**: k6 against the dev stage webhook endpoint to verify the concurrency caps protect Atlas and to record throughput numbers in docs.
- The dev environment needs **no real social credentials and no AWS account**: local Node API + `InlineQueue` + mock provider + `/dev/simulator` + `scripts/simulate-webhook.ts` with signed fixtures.

## 15. Deployment & external dependencies
- **Website**: `npm run build -w web` → upload `apps/web/dist` to Hostinger `public_html` (of the `app` subdomain) via GitHub Actions (FTP/SFTP deploy) or Hostinger Git deploy. `VITE_API_URL` is baked at build time. `.htaccess` handles the SPA fallback + headers.
- **Backend**: `cdk deploy` from GitHub Actions (OIDC role). Stages `dev` and `prod`. `ensure-indexes` + migrations run as a deploy step.
- **Domain**: `app.<domain>` → Hostinger; `api.<domain>` → CloudFront (ACM certificate in us-east-1).
- **Region**: one AWS region that is close to target users **and** has Atlas M0 available; Atlas cluster in the same region (builder picks; documented in `docs/deployment.md`).
- **Owner actions with lead time (start now, in parallel)**:
  1. Meta Business Verification.
  2. Create the Meta app and add the owner's IG as a tester.
  3. Privacy policy + terms URLs live (Phase 2 provides pages).
  4. Meta App Review for the scopes in §9.3 (needs screencast).
  5. OpenAI API key with a spend limit.
  6. Stripe account (UAE supported; verify).
  7. Google Cloud project (for Google sign-in now, YouTube later).
  8. Before WhatsApp: Meta **Tech Provider** onboarding (needed for Embedded Signup).
  9. Before YouTube goes beyond a few customers: Google **API quota audit / increase** request.
  10. **AWS account** with billing alerts (budget alarm at a low amount), and a Lambda concurrency quota increase request.
  11. **A domain** the owner controls, with DNS access to add `app` and `api` records.
  12. MongoDB Atlas account (free M0 cluster).
- Docs: `deployment.md` (Hostinger + AWS), `meta-app-setup.md`, `env.md`.

## 16. Phases
Each phase ends with: summary, files changed, tests run (green), known limitations, before moving on. **Public launch happens after Phase 7** (owner: everything first).

| Phase | Scope | Done when |
|---|---|---|
| **1 Foundation** | Replace Vite template with the monorepo (§7): web (Vite + TanStack Router + Tailwind/shadcn design system, i18n/RTL-ready), api (Hono, local Node server), shared, core (env, log, Mongo client, `forOrg`, indexes), CDK skeleton, test harness, docs set. **Deploy spike**: static site on Hostinger + hello Lambda on `api.<domain>` + cross-subdomain cookie + SQS round trip | Build, lint, typecheck, unit tests pass; spike proves cookie auth across subdomains and SQS → worker latency |
| **2 Accounts & workspaces** | Better Auth (email/password, verify, reset, Google, 2FA), workspaces + roles, trial start + `trial_claims`, app shell + sidebar, overview checklist, onboarding wizard skeleton, Connected Accounts page with **mock provider** connect/disconnect, privacy/terms/data-deletion pages, audit log | A new user can sign up, verify, get a workspace, connect a mock account; isolation + authz tests pass |
| **3 Provider layer & event pipeline** | `SocialProvider` + registry + capability system, Instagram (IG Login) + Facebook adapters, OAuth, token encryption/refresh, webhooks verify/normalize/dedup, SQS worker + DLQ + backoff, sweeper + scheduled_jobs, rate limiter, simulator | A signed simulated comment reaches the engine stub exactly once; the owner's real IG test account connects and its webhook arrives |
| **4 Comment automation & AI builder** | Engine (matcher, policy, idempotent sends), simple-mode builder, public/private reply, keyword logic, AI settings, AI reply generation + guardrails, NL builder → draft → review → activate (streaming), AI preview, follow-gate, pause/resume/duplicate/delete, versions, run log | Owner's real Reel: comment "PRICE" → public reply + DM within seconds; duplicates/loops impossible in tests |
| **5 Knowledge, inbox, follow-ups, CRM** | KB ingestion (S3) + RAG, unified inbox (polling), human takeover, AI DM scope, follow-up sequences, contacts + pipeline + CSV | AI answers only from KB; follow-up never sent outside window (tests) |
| **6 Growth features** | Advanced React Flow builder, analytics + rollups + export, Stripe billing + quotas + trial conversion, team management, WhatsApp then YouTube adapters, TikTok/LinkedIn/X capability stubs | Paid plan upgrade flow works on Stripe test mode; metrics match raw events |
| **7 Hardening & launch** | Security review, perf (Core Web Vitals budgets), E2E + load tests, super-admin area, production deploy, Meta App Review submission support, launch checklist | Launch checklist complete |

Plans: **Starter** (1 account, keyword comment→DM, fixed messages, low monthly events), **Pro** (3 accounts, AI replies, follow-ups, analytics, KB), **Business** (10 accounts, team, inbox, advanced builder, high limits). Prices, exact limits and trial caps are the owner's call before Phase 6 and live in `core/billing/plans.ts`. **Agency** later.

## 17. Left to the builder
- Exact component composition, page layouts and visual polish within §12.
- Chunk sizes, top-k, cache TTLs, retry caps, polling intervals, Lambda memory sizes (defaults given).
- Specific OpenAI model IDs (from OpenAI's current list at implementation time).
- Library choices for PDF/DOCX/CSV parsing and for marketing-page prerendering.
- Migration tooling details; AWS region (within §15's rule).
- Whether to add a CDN (e.g. Cloudflare) in front of the Hostinger site.
