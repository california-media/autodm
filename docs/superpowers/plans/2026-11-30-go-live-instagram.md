# Go live on Instagram: everything between "works on the practice account" and "my real Reel auto-DMs"

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** The owner connects their real Instagram professional account and sees, on the account page, that comments are arriving. A comment from a tester account on their Reel gets the public reply and the private DM. When something fails, the app says in plain words why (for example "Meta hasn't approved messaging for everyone yet"). The owner also has a step-by-step guide and an App Review kit, so stage 2 (everyone) is a form-filling exercise.

**Why now:** The owner said (2026-11-30): only the real-Instagram auto-DM path for now; pricing, AI and the rest wait.

**Architecture:** There is no new subsystem. This plan is small changes in existing code plus scripts and documents:
- the billing switch;
- account health in `accounts` (core, API, web);
- Graph error mapping in `providers/instagram/graph.ts`;
- deploy helper scripts in `scripts/`;
- plain-language guides in `docs/`.

**Spec:** `docs/superpowers/specs/2026-11-28-autodm-design.md`: §9 (providers), §12 (Connected Accounts: "status, permissions, token expiry/problems"), §15 (deployment).
**Builds on:** `phase-4a-automations` (87fa684).

## Scope rulings (owner away)

- **No billing yet.** `BILLING_ENABLED` defaults to `false`. While it's off:
  - the trial never blocks sends;
  - the trial pill and banner are hidden;
  - trial dates are still recorded, so turning billing on later just works.
- **Meta's access stages** (researched 2026-11-30, see `docs/capability-matrix.md`):
  - Standard Access (no App Review) reaches only accounts with a role on the Meta app (testers).
  - Ordinary commenters need Advanced Access, which requires App Review and Business Verification.
  - The app must be in Live mode for comment webhooks.

  The product explains this instead of failing silently.
- **No comment polling fallback yet.** It's built only if the live test shows webhooks don't arrive for testers.

## Global Constraints

- Every Phase 1–4a constraint applies (strict TS, i18n, logical CSS, DataAccess in `apps/`, lint + typecheck + tests before each commit).
- **Never write secrets into the repo.** Scripts read them from a git-ignored local file or the shell.
- **Plain-language copy** for the owner: no "webhook", "token" or "Graph" in UI text; say "comments arriving", "access", "Instagram".

## Review Focus

1. **The account connected fine but Meta never sends comments** (app not Live, or the webhook field isn't subscribed). The account page says "No comments received yet" with what to check, never a silent ✓ (Task 2 test).
2. **A send refused because the commenter isn't a tester** (Standard Access). The run log says so in plain words, and the run isn't retried forever (Task 3 test).
3. **Instagram says this comment already has a private reply** (for example after a crash between send and record). The step counts as already replied, not as a failure (Task 3 test).
4. **Billing off, trial date passed:** sends still go out and no countdown shows (Task 1 test).
5. **The deploy helper run with a missing value** (for example `META_APP_SECRET`) stops before deploying and names the missing value (Task 4 test).

---

### Task 1: Billing switch (trial never blocks while billing is off)

**Files:** `packages/core/src/env.ts`, `engine/policy.ts` (`workspaceCanSend`), `shared/api/auth-config.ts` (+ `features.billing`), the auth-config route, `web/features/shell/{AppShell,Trial}.tsx`, `docs/env.md`.

**Interfaces:** `env.BILLING_ENABLED: boolean` (default false). `workspaceCanSend(data, orgId, now, { billing })` returns true when billing is off. `authConfigSchema.features = { billing: boolean }`.

- [ ] Tests:
  - engine: trial ended + billing off → replies are sent; billing on → `workspace_inactive` (Review Focus 4);
  - web: no trial pill or banner when `features.billing` is false.
- [ ] Commit `feat: billing switch — the trial never blocks replies until billing exists`.

### Task 2: Account health ("are comments arriving?")

**Files:** `packages/core/src/accounts/{detail.ts,health.ts}`, shared `accounts.ts` (`health`), `apps/api/src/http/routes/account-detail.ts` (`POST …/accounts/:id/resubscribe`), `web/features/accounts/{AccountHealth,AccountCard,AccountDetail}.tsx`, `en.json`.

**Interfaces:**
- `accountDetail.health = { receiving: 'yes' | 'not_yet' | 'problem'; lastCommentAt: string | null; signup: 'ok' | 'failed' | 'unknown'; problem: string | null; accessExpiresAt: string | null }`.
  - `receiving` is `yes` when a comment arrived in the last 30 days.
  - `not_yet` means none yet but sign-up is ok.
  - `problem` means sign-up failed, the account is expired or revoked, or `lastError` is set.
- `POST /v1/w/:ws/accounts/:id/resubscribe` (manage) → `{ signup: 'ok' | 'failed', problem }`.
- **UI:** a health card on the account page with a status line, last comment time, a "Try again" button for failed sign-up, and an expandable checklist for `not_yet`:
  - "Is the Meta app Live?"
  - "Is the comments field ticked?"
  - "Is the commenter a tester?"

  The card label shows the real platform name, replacing the hardcoded "Test Instagram" (deferred Phase 2/3 minor).

- [ ] Tests:
  - health derivation for each state (Review Focus 1);
  - the resubscribe route (manage only, other workspace → 404);
  - web: each state's copy and the Try again button.
- [ ] Commit `feat: account health shows whether comments are arriving`.

### Task 3: Instagram errors in plain words

**Files:** `packages/core/src/providers/instagram/{graph.ts,errors.ts}`, `engine/executor.ts`, `web/features/automations/sentences.ts`, `en.json`.

**Interfaces:** `graphRequest` maps Meta errors to stable `providerCode`s:
- `token_invalid` (code 190);
- `rate_limited` (4/17/32/613, retryable);
- `not_approved` (code 10 or 200 without a window subcode: a permission or Standard-Access limit);
- `outside_window` (code 10 subcode 2534022);
- `user_unavailable` (551, or subcode 2534014);
- `already_replied` (a private reply already exists);
- `policy_block` (368);
- otherwise `graph_<code>`.

The table is commented "verify during the live test" with links to the docs. The executor treats `already_replied` on a private reply as `skipped_policy('already_replied_privately')` (Review Focus 3), and `outside_window` as `skipped_policy('outside_messaging_window')`.

- [ ] Tests:
  - the mapping table from recorded error bodies;
  - executor: `not_approved` → step failed with a plain reason and the run failed without retries (Review Focus 2);
  - `already_replied` → skipped, run completed;
  - run log sentences for each.
- [ ] Commit `feat: Instagram refusals explained in plain words`.

### Task 4: Deploy helpers

**Files:** `scripts/golive/{params.ts,check.ts}`, root `package.json` scripts, `infra` context docs, `.gitignore` (`.env.production*`).

**Interfaces:**
- `npm run golive:params -- --stage prod --file .env.production` validates the file against the production env schema (`loadEnv` in production mode). It refuses `ENABLE_MOCK_PROVIDER=true`, `MAIL_DRIVER=dev` and missing Meta values, prints a list with secrets masked, then (`--apply`) writes them to SSM `/autodm/<stage>/…` as `SecureString`. A dry run is the default.
- `npm run golive:check -- --api https://api.<domain> --app https://app.<domain>` checks:
  - `/v1/health` is 200;
  - the webhook verify handshake (with the verify token from the file) echoes the challenge;
  - the app origin's CORS preflight is allowed;
  - `/privacy`, `/terms` and `/data-deletion` are reachable.

  It prints a ✓/✗ list. Each external call is injected for tests.
- `npm run golive:site` builds the web app with `VITE_API_URL` and zips `apps/web/dist` (with `.htaccess`) into `dist/hostinger-site.zip` for upload.

- [ ] Tests:
  - the params validation (missing secret → exit 1 naming it; mock provider refused; masking) (Review Focus 5);
  - the check's pass and fail output with fake fetch.
- [ ] Commit `feat: go-live helper scripts (parameters, checks, site bundle)`.

### Task 5: Owner guide and Meta App Review kit

**Files:**
- `docs/go-live-guide.md` (plain language, numbered, written for the owner);
- `docs/meta-app-review.md`;
- `docs/capability-matrix.md` (access-stage notes);
- `docs/deployment.md` (link both).

**Contents:**
- **Guide stage 1:**
  1. Make Instagram a Professional account.
  2. Create the Meta app with the Instagram use case; copy the Instagram app ID and secret.
  3. Add your Instagram account and a second one as Instagram testers, and accept the invites in Instagram.
  4. Set up AWS, Atlas and the subdomain (what to send the developer).
  5. Fill in the webhook URL, verify token and fields (`comments`, `messages`, `messaging_postbacks`).
  6. Fill in the privacy, terms and data-deletion URLs; app icon and category; switch to Live.
  7. Connect in AutoDM.
  8. Check that the account page says comments are arriving.
  9. Comment PRICE from the second account.
- **Guide stage 2:** Business Verification documents, then App Review.
- **App Review kit:**
  - per-permission "how we use it" text for `instagram_business_basic`, `instagram_business_manage_comments` and `instagram_business_manage_messages` (plus the Human Agent note);
  - a screencast script (connect → create automation → comment → DM → data deletion);
  - the test-user instructions Meta asks for;
  - common rejection reasons.

- [ ] Docs tests: the env docs test still passes; links resolve.
- [ ] Full checks (lint, typecheck, tests, e2e) → commit `docs: go-live guide and Meta App Review kit`.
