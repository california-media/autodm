# Phase 3 — Providers, Real Instagram, Event Pipeline, Practice Simulator

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Each connected account can receive comments and messages. The goal splits into five parts:
- Real Instagram connects through its official OAuth once Meta credentials exist.
- Signed webhooks are verified, de-duplicated, stored and processed into comments and contacts.
- The practice account gets sample posts and a "send a test comment" simulator, so the owner can watch the pipeline work without Meta approval.
- Tokens refresh before they expire.
- The legal pages and Meta's required callbacks exist.

**Architecture:**
- **Provider interface.** Spec §9.1 `SocialProvider` extends the Phase 2 `OAuthProvider`. The mock provider implements all of it: sends go to a tenant `practice_outbox` and posts are fixed samples. The Instagram adapter implements it with an injected `fetch` and is tested against recorded payload fixtures.
- **Webhook ingestion.** A route outside `/v1` reads the raw body, verifies the provider signature, normalizes the payload, inserts `webhook_events` (unique dedupe key) and enqueues `event.process` before returning 200.
- **Event processing.** The job resolves the account, applies the loop guards and upserts `comments` and `contacts`. The automation engine attaches here in Phase 4.

**Tech Stack:** As in Phases 1–2. No new runtime dependencies.

**Spec:** `docs/superpowers/specs/2026-11-28-autodm-design.md` — §6.1–6.3, §8.2 (`webhook_events`, `comments`, `contacts`, `social_posts`), §9 (interface, matrix, Meta requirements), §10.1–10.2 steps 1–2 (normalized events, loop guards), §13.
**Builds on:** `docs/superpowers/plans/2026-11-28-phase-2-app-foundation.md` (DataAccess, `forOrg`, accounts service, harness).

## Scope rulings (owner away; decided here)

- **Facebook Pages moves to the WhatsApp/YouTube phase.** Instagram is the owner's launch platform, and the provider interface keeps Facebook additive.
- **The outbound rate limiter and `scheduled_jobs` sweeper move to Phase 4.** Sends and delays start there; YAGNI.
- **Webhooks are served by the API Lambda** at `/webhooks/:provider`. A separate Lambda gains nothing yet, and the route sits outside `/v1`, so the browser CSRF/JSON guards don't apply.
- **Meta Graph version** is configurable (`META_GRAPH_VERSION`, default `v24.0`). Live behavior is verified during the AWS spike: there are no Meta credentials yet.

## Global Constraints

- Every Phase 1–2 constraint applies:
  - strict TS, no `any`, ESM;
  - logical CSS; i18n copy without "API/webhook/token" words;
  - error body format;
  - DataAccess only in `apps/`;
  - local commits with the attribution line.
- Branch: `phase-3-events` (from `phase-2-app`).
- Webhook signatures are checked on the **raw body** with `timingSafeEqual`. The Instagram check is the header `X-Hub-Signature-256: sha256=<hex HMAC-SHA256(META_APP_SECRET, rawBody)>`.
- Mock webhooks are signed the same way with key `sha256("mock-webhook:" + BETTER_AUTH_SECRET)` (no new env).
- Every webhook POST is persisted **and** enqueued before 200. A storage failure → 500 (Meta retries). A duplicate → 200 with no new job.
- Dedupe keys:
  - comment → `comment:<commentId>`
  - message → `message:<mid>`
  - postback → `postback:<mid>`
  - read → `read:<mid>`
- Loop guards (spec §10.2): an event whose actor is the account itself, or `isEcho`, is stored `ignored` and never reaches automations.
- New env vars:
  - `META_APP_ID?`, `META_APP_SECRET?`, `META_WEBHOOK_VERIFY_TOKEN?`: all three or none. With all three, Instagram is `available: true` in the catalog.
  - `META_GRAPH_VERSION` (default `v24.0`).
- Instagram OAuth scopes: `instagram_business_basic,instagram_business_manage_comments,instagram_business_manage_messages`.
- Tokens: short-lived → long-lived exchange on connect. Refresh when fewer than **10 days** remain. Refresh failure → account `status: 'expired'`; the UI offers **Reconnect**.

## Review Focus

1. **A webhook replayed or re-delivered by Meta.** Exactly one stored event and one processed comment (Task 4 test).
2. **A webhook with a bad or missing signature, or for an account no workspace has connected.** Rejected (401) or stored `ignored` respectively, never processed into a workspace (Task 4/5 tests).
3. **The account's own reply comes back as a webhook.** Stored as an own comment, flagged `isOwn`, and never triggers anything (Task 5 test).
4. **Instagram returns an error during connect or refresh** (expired code, revoked permission). The user sees `connect=failed` or the account turns "Needs reconnecting". Nothing crashes and no partial account is left (Task 3/6 tests).
5. **Meta data-deletion or deauthorize callback with a forged `signed_request`.** Rejected 400. A valid callback disconnects that Instagram user's accounts in every workspace and returns Meta's `{ url, confirmation_code }` (Task 1 test).

---

### Task 1: Legal pages and Meta callbacks

**Files:**
- Create: `apps/web/src/marketing/pages/{PrivacyPage,TermsPage,DataDeletionPage}.tsx`, `apps/web/src/marketing/LegalLayout.tsx`
- Create: `packages/core/src/meta/signed-request.ts`, `apps/api/src/http/routes/meta.ts`
- Modify: `apps/web/src/marketing/{paths.ts,render.tsx}`, `LandingPage.tsx` (footer links), `apps/web/src/routes/{privacy,terms,data-deletion}.tsx` (SPA routes reusing the pages), `SignUpForm` terms line → links, `packages/core/src/env.ts` (META_*), `.env.example`, `docs/env.md`
- Test: `apps/web/scripts/prerender.test.ts` (extend), `packages/core/src/meta/signed-request.test.ts`, `apps/api/src/http/meta.test.ts`

**Interfaces:**
- `MARKETING_PATHS = ['/', '/privacy', '/terms', '/data-deletion']`.
- `parseSignedRequest(signedRequest: string, appSecret: string): { user_id: string; algorithm: 'HMAC-SHA256'; issued_at?: number } | null`. It splits on `.`, base64url-decodes the payload, and HMAC-SHA256s the payload part with the secret, compared in constant time.
- `POST /meta/deauthorize` and `POST /meta/data-deletion` (form body `signed_request`):
  - 404 unless `META_APP_SECRET` is set;
  - forged → 400 `invalid_signed_request`.
  - On success, both disconnect every `social_accounts` doc with `provider: 'instagram', providerAccountId: user_id` (audit `account.disconnected`, `meta.reason: 'deauthorized'`).
  - Data-deletion also stores `meta_deletion_requests { _id: code, userId, status: 'completed', createdAt }` (system) and returns `{ url: APP_ORIGIN + '/data-deletion?code=' + code, confirmation_code: code }`.
- Legal page copy is plain English, owner-reviewable drafts, naming AutoDM and `VITE_CONTACT_EMAIL` (default `privacy@autodm.app`). It covers what is collected (account profile, comments and messages processed for automations, encrypted access keys), why, retention (12 months default, spec §13), deletion (disconnect or the data-deletion steps), and no selling of data.

- [ ] **Step 1: Tests.**
  - Prerender writes `privacy/index.html`, `terms/index.html` and `data-deletion/index.html`, each with an h1.
  - `parseSignedRequest` accepts a correctly signed request and rejects a tampered payload, the wrong secret, and garbage.
  - The API callbacks: forged → 400; valid deletion → 200 with `confirmation_code`, and a connected Instagram account in two workspaces is gone from both; unset secret → 404.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npm test && npm run build -w @autodm/web` (with `VITE_API_URL`) → PASS.
- [ ] **Step 5:** Commit `feat: legal pages and meta deauthorize/data-deletion callbacks`.

### Task 2: SocialProvider interface, practice account outbox and posts

**Files:**
- Modify: `packages/core/src/providers/{types.ts,mock.ts,registry.ts,index.ts}`, `packages/core/src/errors.ts`, `packages/core/src/db/{system.ts,indexes.ts}`
- Create: `packages/core/src/providers/events.ts` (NormalizedEvent + schema), `packages/core/src/practice/outbox.ts`
- Test: `packages/core/src/providers/mock.test.ts` (extend), `packages/core/src/practice/outbox.test.ts`

**Interfaces:**
- Errors: `class CapabilityError extends AppError` (`code: 'capability_unavailable'`, 422).
- Event type: `NormalizedEvent = { provider: ProviderId; accountProviderId: string; kind: 'comment'|'dm'|'postback'|'read'; actor: { providerUserId: string; username?: string }; objectId: string; postId?: string; parentId?: string; text?: string; payload?: string; occurredAt: Date; isEcho: boolean }`, with `dedupeKeyFor(e: NormalizedEvent): string`.
- Context and value types:
  - `ProviderContext = { providerAccountId: string; accessToken: string; scope?: TenantScope; accountId?: ObjectId }` (the mock needs scope + accountId to write the outbox).
  - `OutboundMessage = { text: string; quickReplies?: { title: string; payload: string }[] }`.
  - `ProviderPost = { providerPostId; kind: 'reel'|'post'|'video'|'story'; caption: string|null; thumbnailUrl: string|null; permalink: string|null; postedAt: Date }`.
- `interface SocialProvider extends OAuthProvider` adds:
  - `refreshAccessToken(token): Promise<{ accessToken; tokenExpiresAt: Date|null }>`
  - `subscribeToWebhooks(ctx): Promise<void>`
  - `getPosts(ctx, opts?: { limit?: number }): Promise<ProviderPost[]>`
  - `sendPublicCommentReply(ctx, commentId, text): Promise<{ id: string }>`
  - `sendPrivateReply(ctx, commentId, msg: OutboundMessage): Promise<{ id: string }>`
  - `sendDirectMessage(ctx, recipientId, msg): Promise<{ id: string }>`
  - `checkFollowStatus(ctx, userId): Promise<'following'|'not_following'|'unknown'>`
  - `verifyWebhook(req: { rawBody: string; headers: Headers }): boolean`
  - `normalizeWebhookEvent(payload: unknown): NormalizedEvent[]`
- `getProvider(env, id)` now returns `SocialProvider`.
- Mock provider:
  - **Posts:** three fixed posts per account: `mock_post_1` reel "New cupcake flavours 🧁", `mock_post_2` post "Weekend opening hours", `mock_post_3` reel "Behind the scenes at the bakery", dated now −1/−3/−6 days.
  - **Sends:** written to tenant `practice_outbox { accountId, kind: 'public_reply'|'private_reply'|'dm', to, text, quickReplies, refId, createdAt }`, returning `{ id: 'mock_out_<objectid>' }`.
  - **Follow status:** `unknown` unless the user id ends in `_follower` (→ `following`) or `_nonfollower` (→ `not_following`).
  - **Webhooks:** `verifyWebhook` uses the mock signature. `normalizeWebhookEvent` accepts the same shape Instagram sends (`{ object: 'instagram', entry: [...] }`), so the pipeline is identical.
- Outbox: `listPracticeOutbox(scope, accountId, limit = 50)`.

- [ ] Steps: test (posts deterministic; sends write the outbox and return ids; follow-status rules; signed mock payload verified and normalized; unsigned rejected) → FAIL → implement → PASS → commit `feat(core): social provider interface and practice account`.

### Task 3: Instagram adapter (Instagram API with Instagram Login)

**Files:**
- Create: `packages/core/src/providers/instagram/{instagram.ts,graph.ts,normalize.ts}`, `packages/core/src/providers/instagram/fixtures/*.json`
- Modify: `registry.ts` (available when META_* set)
- Test: `packages/core/src/providers/instagram/instagram.test.ts`

**Interfaces:**
- `createInstagramProvider(env, fetchImpl: typeof fetch = fetch): SocialProvider`.
- Endpoints (base `https://graph.instagram.com/<META_GRAPH_VERSION>` unless noted):
  - **authorizationUrl:** `https://www.instagram.com/oauth/authorize?client_id&redirect_uri&response_type=code&scope=<scopes>&state`.
  - **exchangeCode:**
    1. POST `https://api.instagram.com/oauth/access_token`, form `client_id, client_secret, grant_type=authorization_code, redirect_uri, code`;
    2. GET `https://graph.instagram.com/access_token?grant_type=ig_exchange_token&client_secret&access_token`;
    3. GET `/me?fields=user_id,username,name,profile_picture_url,account_type`.

    Identity uses `providerAccountId = user_id`. `account_type` not in `BUSINESS|MEDIA_CREATOR` → `ValidationError('instagram_account_type')`.
  - **refreshAccessToken:** GET `https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token`.
  - **subscribeToWebhooks:** POST `/me/subscribed_apps?subscribed_fields=comments,messages,messaging_postbacks`.
  - **getPosts:** GET `/me/media?fields=id,caption,media_product_type,media_type,permalink,thumbnail_url,media_url,timestamp&limit`. `media_product_type: REELS` → `reel`, `STORY` → `story`, `VIDEO` → `video`, else `post`.
  - **sendPublicCommentReply:** POST `/<commentId>/replies` with `message`.
  - **sendPrivateReply:** POST `/me/messages` with `{ recipient: { comment_id }, message }`.
  - **sendDirectMessage:** `{ recipient: { id } }`. Quick replies → `message.quick_replies: [{ content_type: 'text', title, payload }]`.
  - **checkFollowStatus:** GET `/<userId>?fields=is_user_follow_business` → following / not_following; any error → `unknown` (never guess, spec §10.4).
  - **revoke:** DELETE `/me/permissions` (best effort).
- Graph errors → `ProviderError(code, httpStatus, retryable)`: 429 / code 4, 17, 32 or 613 → retryable; 190 → `token_invalid`; others not retryable.
- `normalizeWebhookEvent` handles:
  - `entry[].changes[field=comments|live_comments]` → `comment`;
  - `entry[].messaging[].message` → `dm` (`is_echo` → `isEcho`);
  - `.postback` → `postback`;
  - `.read` → `read`.

  Unknown fields are skipped, never thrown.

- [ ] Steps: tests with a fake `fetch` recording calls and returning fixtures (OAuth happy path; personal account rejected; refresh; each send body shape; follow-status mapping incl. error → unknown; error classification; normalize fixtures for comment, reply, DM, echo, postback, unknown field) → FAIL → implement → PASS → commit `feat(core): instagram provider`.

### Task 4: Webhook ingestion

**Files:**
- Create: `packages/core/src/events/ingest.ts`, `apps/api/src/http/routes/webhooks.ts`
- Modify: `db/system.ts` (`webhook_events`), `db/indexes.ts` (unique `{provider, dedupeKey}`, TTL 30 d on `receivedAt`), `apps/api/src/http/app.ts`, `apps/api/src/handlers/worker.ts` (visibility backoff)
- Test: `packages/core/src/events/ingest.test.ts`, `apps/api/src/http/webhooks.test.ts`, `apps/api/src/handlers/worker.test.ts` (extend)

**Interfaces:**
- `ingestWebhook(deps: { data; queue; env; logger }, provider: SocialProvider, req: { rawBody; headers }): Promise<{ accepted: number; duplicates: number }>`:
  - throws `UnauthorizedError` on a bad signature;
  - per event: insert `webhook_events { provider, dedupeKey, accountProviderId, event, status: 'received', receivedAt }`; duplicate key → count it and skip; else enqueue `{ type: 'event.process', payload: { eventId } }` and set `enqueuedAt`;
  - a duplicate whose `enqueuedAt` is missing is enqueued again (spec §6.1).
- Routes:
  - `GET /webhooks/:provider`: `hub.mode=subscribe` + matching verify token → 200 challenge text, else 403.
  - `POST /webhooks/:provider` → 200 `EVENT_RECEIVED`; 401 on a bad signature; 404 for unavailable providers.
- Worker: `processSqsBatch(records, handlers, logger, opts?: { setVisibility?: (receiptHandle: string, seconds: number) => Promise<void> })`. For retryable failures it calls `setVisibility(handle, computeBackoffSec(attempt))` before reporting the failure.

- [ ] Steps: tests (valid signed mock payload → 1 event + 1 job; same payload again → 0 jobs; bad signature → 401; verify-token GET; worker calls `setVisibility` with backoff on retryable failure) → FAIL → implement → PASS → commit `feat: webhook ingestion with dedupe and retry backoff`.

### Task 5: Event processing (comments, contacts, posts sync)

**Files:**
- Create: `packages/core/src/events/process.ts`, `packages/core/src/posts/sync.ts`
- Modify: `apps/api/src/jobs.ts` (`event.process`, `posts.sync`), `accounts/service.ts` (after connect: subscribe webhooks best-effort + enqueue `posts.sync`), `db/indexes.ts`
- Test: `packages/core/src/events/process.test.ts`, `packages/core/src/posts/sync.test.ts`

**Interfaces:**
- `processEvent(deps: { data; env; logger }, eventId: string): Promise<'processed'|'ignored'>`:
  - resolves `social_accounts` by `(provider, providerAccountId = event.accountProviderId)` via a core-internal cross-tenant lookup returning only `{ _id, orgId }`; none → `ignored` (reason `unknown_account`);
  - for comments: upsert tenant `comments { accountId, postId, providerCommentId, parentId, author, text, isOwn, createdAt }` (unique `{orgId, accountId, providerCommentId}`);
  - not own and not echo → upsert tenant `contacts { accountId, provider, providerUserId, username, stage: 'new', tags: [], source: { postId, commentId }, firstSeenAt, lastSeenAt }` (unique `{orgId, accountId, providerUserId}`, `$setOnInsert` for first-seen fields);
  - DMs and postbacks update the contact's `lastInboundAt` (opens the 24 h window, §10.3);
  - updates the event `status` and `orgId`.
- `syncPosts(deps, scope, accountId): Promise<number>` → upserts tenant `social_posts` (unique `{orgId, accountId, providerPostId}`).
- Engine hook: `processEvent` returns the stored comment/contact ids. Phase 4 attaches matching there.

- [ ] Steps: tests (comment from a follower → comment + contact; same event twice → one comment; own comment → `isOwn`, no contact, status processed; echo → ignored; unknown account → ignored; DM → `lastInboundAt` set; posts sync upserts 3 mock posts idempotently) → FAIL → implement → PASS → commit `feat(core): process events into comments, contacts and posts`.

### Task 6: Token refresh, reconnect, scheduled cron

**Files:**
- Create: `packages/core/src/accounts/refresh.ts`, `apps/api/src/handlers/cron.ts`
- Modify: `infra/lib/api-stack.ts` (cron Lambda + EventBridge `rate(1 day)`), `apps/web/src/features/accounts/AccountCard.tsx` (Reconnect for `expired`)
- Test: `packages/core/src/accounts/refresh.test.ts`, `infra/test/api-stack.test.ts` (extend)

**Interfaces:**
- `refreshExpiringTokens(deps: { data; keyring; env; logger }, now = new Date()): Promise<{ refreshed: number; expired: number }>`: scans (core-internal cross-tenant) active accounts with `tokenExpiresAt < now + 10 d`. Success → new encrypted token and expiry. `token_invalid` or any non-retryable error → `status: 'expired'` with `lastError`.
- The cron Lambda runs `{ 'tokens.refresh': … }` daily (and is the home for Phase 4 schedules).
- CDK: `CronFunction` (arm64, Node 26, same env and SSM grant) and an `AWS::Scheduler::Schedule` or `Events::Rule` `rate(1 day)`.
- Reconnect = the same connect flow; reconnecting in the same workspace refreshes the token and sets `active` (exists since Phase 2).

- [ ] Steps: tests (refresh updates the token; a failure marks the account expired; fresh tokens untouched; CDK has the cron function + daily rule; card shows "Reconnect" for expired) → FAIL → implement → PASS → commit `feat: token refresh and reconnect`.

### Task 7: Account detail page with the practice simulator

**Files:**
- Create: `apps/api/src/http/routes/practice.ts`, `apps/api/src/http/routes/account-detail.ts`, `apps/web/src/routes/w/$workspace/accounts.$accountId.tsx`, `apps/web/src/features/accounts/{AccountDetail,PostsGrid,CommentsList,PracticeComposer,OutboxList}.tsx`
- Modify: `packages/shared/src/api/accounts.ts` (detail contracts), `AccountCard` (link "Open"), `en.json`
- Test: `apps/api/src/http/practice.test.ts`, `apps/web/src/features/accounts/detail.test.tsx`

**Interfaces:**
- `GET /v1/w/:ws/accounts/:id` → `{ account, posts: Post[], comments: Comment[] (newest 30), outbox: OutboxItem[] (newest 30, practice only) }`.
- `POST /v1/w/:ws/accounts/:id/posts/sync` (manage) → `{ synced: number }`.
- `POST /v1/w/:ws/practice/comments` (member; practice accounts only; body `{ accountId, postId, username, text }`) builds an Instagram-shaped payload, signs it with the mock key and calls `ingestWebhook` → 202 `{ accepted }`. The comment then appears through the real pipeline: InlineQueue locally, SQS when deployed.
- The UI shows:
  - the posts grid (thumbnail placeholder by kind, caption, date);
  - "Recent comments" (author, text, post, time; own comments badged "You"), polled every 5 s;
  - for practice accounts, a "Try it: send a test comment" composer (username default `happy.customer`, text, post select);
  - "Messages AutoDM sent (practice)", which stays empty until Phase 4.

  Copy is plain language.
- Contracts:
  - `Post = { id; providerPostId; kind; caption; thumbnailUrl; permalink; postedAt }`
  - `Comment = { id; postId; author: { username }; text; isOwn; createdAt }`
  - `OutboxItem = { id; kind; to; text; createdAt }`

- [ ] Steps: tests (API: test comment → appears in the detail's comments after `queue.drain()`; non-practice account → 404; other workspace → 404; web: composer posts and the list refreshes; outbox empty state) → FAIL → implement → PASS → commit `feat: account page with practice comment simulator`.

### Task 8: Docs, e2e, capability log

**Files:** `docs/{api.md,data-model.md,architecture.md,env.md,capability-matrix.md,deployment.md}`, `tests/e2e/app-journey.spec.ts` (extend)

- [ ] E2E: after connecting the practice account → open it → send test comment "PRICE please" → it appears under Recent comments.
- [ ] Docs:
  - webhook URLs for the Meta dashboard (`https://api.<domain>/webhooks/instagram`, verify token);
  - the deauthorize and data-deletion callback URLs;
  - the new collections and env;
  - the capability-matrix verification log: Instagram endpoints, "implemented against docs; verify live in spike".
- [ ] Full checks (`lint`, `typecheck`, `test`, `build`, `e2e`) → commit `docs: phase 3`.
