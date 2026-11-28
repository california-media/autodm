# Architecture

Source of truth for decisions: [the design spec](superpowers/specs/2026-11-28-autodm-design.md) (§6 runtime, §7 folders). This page describes what is built.

## Runtime

```
 Browser ──► app.<domain>  (Hostinger shared hosting: static SPA + prerendered marketing pages)
    │
    │ fetch with cookies (CORS, credentials)
    ▼
 api.<domain> ──► CloudFront ──(adds x-origin-verify)──► Lambda Function URL ──► λ api (Hono)
                                                                                    │
                                                              SQS SendMessage ◄─────┘
                                                                    │
                                              SQS event source ──► λ worker ──► MongoDB Atlas
                                              (batch 10, max concurrency 10,
                                               partial batch failures → retry,
                                               6 receives → dead-letter queue → alarm)
```

- **Website.** `apps/web` builds to plain files. Marketing pages (`/` today) are rendered to static HTML at build time and ship no JavaScript. Every other path is served `app.html` (the SPA) by `.htaccess`. A small inline script sets light or dark theme before first paint, and its hash is pinned in the Content-Security-Policy.
- **API.** One Hono app (`apps/api/src/http/app.ts`), used in two ways:
  - Locally: `@hono/node-server` with an in-process queue.
  - On AWS: `hono/aws-lambda` behind a Function URL.

  CloudFront is the only intended entry point. It adds a secret `x-origin-verify` header, and the API rejects requests without it in constant time. Origin access control was rejected because it requires callers (browsers, Meta webhooks) to sign POST bodies.
- **Worker.** `apps/api/src/handlers/worker.ts` handles each SQS batch.
  - Malformed or unknown jobs are logged and acknowledged, never retried.
  - Other failures go back to SQS for retry; after 6 receives a message moves to the DLQ, which raises a CloudWatch alarm.
- **Config.** Plain settings are Lambda environment variables. Secrets are SSM Parameter Store SecureStrings under `/autodm/<stage>/`, loaded once per cold start (`apps/api/src/bootstrap.ts`). Exception: `ORIGIN_VERIFY_SECRET` is a Lambda env var (and in the CloudFormation template), because CloudFront's custom origin header must be set in the template.

## Request path (API)

1. `requestId` sets `x-request-id` and adds a child logger.
2. `originVerify` checks the CloudFront secret (skipped locally).
3. `secureHeaders` adds security headers.
4. `cors` echoes only `APP_ORIGIN`, with credentials.
5. `requireAppOrigin` requires `Origin: APP_ORIGIN` on POST/PUT/PATCH/DELETE (CSRF defence).
6. Routes run.
7. Errors become `{ "error": { "code", "message", "requestId" } }`, with no stack traces.

## Queue model

`packages/core/src/queue` defines `JobQueue` (`enqueue`, `enqueueBatch`) with two drivers:

| Driver | Used by | Notes |
|---|---|---|
| `InlineQueue` | local server, tests | Runs handlers in-process after the current tick; `drain()` waits for completion. |
| `SqsQueue` | Lambda API | JSON message body; delay ≤ 900 s (the SQS limit); batches of 10. |

Handlers are registered by job type in `apps/api/src/jobs.ts` and shared by both drivers. SQS delivers at least once, so every handler must be idempotent.

`computeBackoffSec` (exponential, full jitter, base 10 s, cap 900 s) is ready for per-message visibility backoff in Phase 3.

## Data access

All tenant data goes through `forOrg(db, orgId)`. Non-tenant collections must be on an allow-list (`systemCollection`). See [data-model.md](data-model.md).

## Exit paths

- **Queue.** `JobQueue` can get a BullMQ/Redis driver if the backend ever moves to a VPS. Handlers don't change.
- **Website.** The static site can move from Hostinger to S3 + CloudFront unchanged; `.htaccess` rules become CloudFront functions.
- **Database.** Atlas M0 → a paid tier is a connection-string change. Then raise the worker `maxConcurrency` and the per-instance `maxPoolSize` together.

## Accounts, workspaces and connecting social accounts (Phase 2)

- **Auth.** Better Auth runs inside the API (`packages/core/src/auth/auth.ts`):
  - email and password, with required email verification (`MAIL_DRIVER=smtp`, or the local test inbox);
  - password reset, optional Google, and TOTP two-step sign-in;
  - the organization plugin, where an organization is a workspace.

  Creating a workspace sets a 14-day trial and writes `workspace.created` to the activity log.
- **Tenancy.** `requireUser` turns the session cookie into a user. `requireMember` turns `:workspace` into the caller's membership, which sets the `forOrg` scope. Non-members get `404`.
- **Connect flow** (practice Instagram now; real Instagram in Phase 3 behind the same `OAuthProvider` interface):

  ```
  web  POST /v1/w/:ws/accounts/connect ─► state (random, 10 min, bound to user+workspace) ─► { url }
  browser ─► provider consent (practice: app /oauth/mock) ─► API /v1/oauth/:provider/callback?code&state
  API: consume state → re-check membership → exchange code → encrypt token → enforce
       one-workspace-per-account + one-trial-per-account → audit → 302 app /w/:ws/accounts?connect=…
  ```
- **Secrets at rest.** Platform access keys are encrypted with AES-256-GCM using `TOKEN_ENCRYPTION_KEYS`. The first key encrypts; listed older keys can still decrypt, which allows rotation.

## Events from social platforms (Phase 3)

```
Instagram ──POST /webhooks/instagram──► verify X-Hub-Signature-256 (raw body)
                                         normalize → NormalizedEvent[]
                                         insert webhook_events (unique dedupeKey) → enqueue event.process
                                         200 EVENT_RECEIVED
worker: event.process ─► find the workspace owning the account (ids only)
                         echo / own message → ignored · own comment → stored with isOwn (no contact)
                         comment → comments + contacts · DM / button tap → contact.lastInboundAt
                         → Phase 4: automation matching
daily cron ─► renew access keys expiring within 10 days (refusal → account "Needs reconnecting")
connect ─► account.setup job: subscribe to events (best effort) + load recent posts
```

- **Providers** (`packages/core/src/providers`) implement `SocialProvider` (spec §9.1).
  - **Instagram** (`instagram/instagram.ts`) is built against Meta's documented Instagram-Login endpoints and tested with recorded payloads. It is verified live during the deploy spike.
  - **The practice account** (`mock.ts`) uses the same payload shapes. Its "sends" go to `practice_outbox`, and its posts are three fixed samples.
- **Worker retries.** Retryable failures (rate limits, outages) are delayed with exponential backoff and jitter (`ChangeMessageVisibility`). Permanent failures (bad data, revoked access) are acknowledged and logged.
