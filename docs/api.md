# API

Base URL: `API_ORIGIN` (locally `http://localhost:8787`; deployed `https://api.<domain>` via CloudFront). Contracts (Zod schemas) live in `packages/shared/src/api/`.

## Conventions

- JSON in and out. Errors always look like:

  ```json
  { "error": { "code": "forbidden", "message": "Request origin not allowed", "requestId": "4f0c…" } }
  ```

  `message` is safe to show to people. Internal errors return `internal_error` with a generic message; details go to the logs only.
- Every response carries `x-request-id`; quote it when reporting a problem.
- Browsers send cookies (`credentials: 'include'`). CORS allows only `APP_ORIGIN`.
- `POST`, `PUT`, `PATCH` and `DELETE` require `Origin: APP_ORIGIN`, otherwise the response is `403 forbidden`.
- Deployed: requests that don't come through CloudFront get `403 forbidden`.

| Code | HTTP | Meaning |
|---|---|---|
| `not_found` | 404 | Unknown route or resource |
| `unauthorized` | 401 | Sign-in required (from Phase 2) |
| `forbidden` | 403 | Origin not allowed, or not permitted |
| `validation_failed` | 400 | Input failed validation (`details` in logs) |
| `unsupported_media_type` | 415 | A mutating request had a non-JSON body |
| `account_in_use` / `trial_already_used` | 409 | Connect-flow rules (reported via the callback redirect) |
| `bad_request` | 4xx | Malformed request |
| `internal_error` | 500 | Unexpected failure |

## Authentication

Better Auth serves everything under `/api/auth/*` (sign-up, sign-in, email verification, password reset, sessions, two-step sign-in, workspace creation). The session is an `autodm.session_token` cookie (`Domain=COOKIE_DOMAIN` on deployed stages). The web app uses the Better Auth client (`apps/web/src/lib/auth-client.ts`).

AutoDM disables Better Auth organization endpoints it doesn't support yet: update, delete, leave, invitations, members, roles and teams. They return `404`. Workspace settings go through `PATCH /v1/w/:workspace`, which is audited.

Roles: `owner`, `admin` and `member` (shown as "Agent"). "Manage" below means owner or admin.

## Endpoints

### `GET /v1/health`

`200 { "status": "ok", "version": "0.0.0-dev", "time": "2026-11-28T11:10:49.374Z" }`, with `Cache-Control: no-store`.

### Deploy spike (only when `ENABLE_SPIKE_ROUTES=true`)

| Method and path | Response | Purpose |
|---|---|---|
| `POST /v1/spike/cookie` | `204`, with `Set-Cookie: autodm_spike=1; Max-Age=600; Domain=<COOKIE_DOMAIN>; Path=/; HttpOnly; Secure; SameSite=Lax` | Sets a test cookie |
| `GET /v1/spike/cookie` | `200 { "present": boolean }` | Checks whether the browser sent it back across subdomains |
| `POST /v1/spike/pings` | `201 { "id": string }` | Stores a ping and queues a `spike.ping` job |
| `GET /v1/spike/pings/:id` | `200 { "id", "sentAt", "processedAt", "latencyMs" }` or `404` | Shows queue latency once the worker has processed it |

### Workspaces (signed in)

| Method and path | Who | Response |
|---|---|---|
| `GET /v1/auth-config` | anyone | `{ google, mockProvider, devMailbox }` |
| `GET /v1/workspaces` | signed in | `{ workspaces: [{ id, slug, name, role }] }` |
| `GET /v1/w/:workspace` | member | `{ id, slug, name, timezone, role, trial: { endsAt, daysLeft, active } }` |
| `PATCH /v1/w/:workspace` | manage | body `{ name?, timezone? }` (at least one); returns the workspace; audits `workspace.updated` |
| `GET /v1/w/:workspace/overview` | member | `{ checklist: { accountConnected, automationCreated, automationTested, automationActive }, trial, accounts }` |
| `GET /v1/w/:workspace/audit?before=&limit=` | manage | `{ items: [{ id, action, actor: { id, name }, target, meta, createdAt }], nextBefore }`, newest first |

A workspace you're not a member of returns `404 not_found` (never `403`), so workspace addresses can't be probed.

### Connected accounts

| Method and path | Who | Response |
|---|---|---|
| `GET /v1/w/:workspace/providers` | member | `{ providers: [{ id, name, available, reason }] }` |
| `GET /v1/w/:workspace/accounts` | member | `{ accounts: [{ id, provider, username, displayName, avatarUrl, status, connectedAt, capabilities }] }`; never includes credentials |
| `POST /v1/w/:workspace/accounts/connect` | manage | body `{ provider }` → `{ url }` (open it in the browser) |
| `DELETE /v1/w/:workspace/accounts/:id` | manage | `204`; audits `account.disconnected` |
| `GET /v1/oauth/:provider/callback?code&state\|error` | signed-in browser | `302` back to the app with `?connect=connected\|cancelled\|account_in_use\|trial_already_used\|invalid_state\|not_found\|failed` |

The `state` value is random, single-use, valid for 10 minutes, and bound to the user and workspace that started the connection.

### Development only

| Method and path | Condition | Response |
|---|---|---|
| `GET /v1/dev/mailbox?to=` | `MAIL_DRIVER=dev` (local only) | `{ messages: [{ to, subject, links, createdAt }] }` |

### Account page and practice simulator

| Method and path | Who | Response |
|---|---|---|
| `GET /v1/w/:workspace/accounts/:id` | member | `{ account, practice, posts[], comments[] (newest 30), outbox[] (practice only) }` |
| `POST /v1/w/:workspace/accounts/:id/posts/sync` | manage | `{ synced }` |
| `POST /v1/w/:workspace/practice/comments` | member, practice accounts only | body `{ accountId, postId, username, text }` → `202 { accepted }`. The comment is signed like an Instagram webhook and goes through the real ingestion pipeline. |
| `POST /v1/w/:workspace/practice/messages` | member, practice accounts only | body `{ accountId, username, text, payload?, follow? }` → `202 { accepted }`. The practice person sends a message, or taps a button AutoDM sent them (`payload` = the quick reply's payload). With `follow: true`, they start following the account first, so the follower check says "following". |

Each outbox item also has `recipient` (the practice person's username, or `null`) and `quickReplies` (`[{ title, payload }]` or `null`).

### Automations (spec §10.6)

| Method and path | Who | Response |
|---|---|---|
| `GET /v1/w/:workspace/automations` | member | `{ automations: [{ id, name, status, accountId, account { username, practice } \| null, trigger { anyComment, keywords[], posts: 'all' \| n }, hasUnpublishedChanges, stats { runs, completed, skipped, failed }, updatedAt }] }`, oldest first (the order in which they win) |
| `POST /v1/w/:workspace/automations` | manage | body = simple form (`simpleAutomationSchema`) → `201 { id }`, status `draft`; audits `automation.created` |
| `GET /v1/w/:workspace/automations/:id` | member | `{ automation { id, name, status, form, activeVersion, stats, createdAt, updatedAt }, hasUnpublishedChanges, overlaps[] }`. `overlaps` names other live automations on the same account that could answer the same comments. |
| `PUT /v1/w/:workspace/automations/:id` | manage | body = simple form → `204`. Edits the draft only; a live automation keeps running its active version. |
| `POST /v1/w/:workspace/automations/:id/activate` | manage | `{ version }`. Checks the account is connected and can do what the form asks, compiles the graph and stores a new immutable version. Audits `automation.activated`. |
| `POST /v1/w/:workspace/automations/:id/pause` · `…/resume` | manage | `204`. Runs already waiting for a tap still finish. |
| `POST /v1/w/:workspace/automations/:id/duplicate` | manage | `201 { id }` ("Copy of …", draft) |
| `DELETE /v1/w/:workspace/automations/:id` | manage | `204`. Archives: hidden everywhere, never matched again, run history kept. |
| `GET /v1/w/:workspace/automations/:id/runs` | member | newest 50 `{ runs: [{ id, status, error, contact { username }, comment { text } \| null, createdAt, log: [{ nodeId, kind, status, reason?, text?, result?, at }] }] }` |

Validation errors are `400 validation_failed`, with `details.issues` (form fields) or `details.reason` (`account_not_active`, `capability_missing`, `invalid_status`).

## Platform webhooks and Meta callbacks (outside `/v1`)

These routes carry no browser Origin or JSON rules. Trust comes from signatures.

| Method and path | Purpose |
|---|---|
| `GET /webhooks/:provider?hub.mode=subscribe&hub.verify_token&hub.challenge` | Meta subscription check. Returns the challenge only when the verify token matches. |
| `POST /webhooks/:provider` | Receives events. `X-Hub-Signature-256` is checked on the raw body. Each event is stored once (dedupe key) and queued before `200 EVENT_RECEIVED`. Bad signature → `401`; unconfigured platform → `404`. |
| `POST /meta/deauthorize` | Meta `signed_request` (form). Disconnects that Instagram user's accounts in every workspace. |
| `POST /meta/data-deletion` | Same, plus `{ url, confirmation_code }` for Meta. |
| `GET /meta/data-deletion/:code` | `{ code, status: 'completed' }` for the status page (`/data-deletion/status?code=`). |
