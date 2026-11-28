# Phase 2 — The App: Accounts, Workspaces, Dashboard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A person can create an account, verify their email, sign in (optionally with 2FA), create a workspace, connect a test Instagram account, and land on a real dashboard. The dashboard has the full AutoDM sidebar, a setup checklist, connected-account cards, workspace and security settings, and an activity log. Everything clickable really works.

**Architecture:**
- **Auth:** Better Auth runs inside the existing Hono API at `/api/auth/*`. It uses the MongoDB adapter, the organization plugin (organization = workspace) and the two-factor plugin.
- **App data:** routes live under `/v1/w/:workspace/*`. Every request passes `requireUser` → `requireMember`, and routes receive a tenant facade, never a raw `Db`.
- **Test Instagram account:** connecting uses a dev-only mock provider with a real OAuth-shaped flow (signed one-time state, consent page, callback, encrypted token at rest). Phase 3 swaps in real Instagram behind the same interface.
- **Web:** gains auth pages, onboarding, the app shell and three live sections (Overview, Connected Accounts, Settings). The remaining sidebar sections show a non-interactive "Soon" badge.

**Tech Stack:** Phase 1 stack, plus better-auth 1.7, nodemailer 10, react-hook-form 7 + @hookform/resolvers, qrcode.

**Spec:** `docs/superpowers/specs/2026-11-28-autodm-design.md`: §5 decisions, §8.1–8.2 tenancy and collections, §9.1 provider interface, §10.8, §12 (sidebar, overview, onboarding, accounts), §12.1 trial, §13 security, §16 Phase 2 row.
**Previous plan:** `docs/superpowers/plans/2026-11-28-phase-1-foundation.md` (carry-overs in Task 1).

## Scope rulings (made before planning)

- **Legal pages (privacy, terms, data-deletion) move to Phase 3**, where Meta App Review first needs them. The owner asked for focus on the app, not the website.
- **Roles.** Better Auth's built-in roles `owner | admin | member` are used as-is; the UI labels `member` as "Agent" (spec §8.2).
- **No Team or invitations UI.** Team management is Phase 6 per spec §16; the Team item shows "Soon".
- **Audit events in Phase 2:** `workspace.created`, `workspace.updated`, `account.connected`, `account.disconnected`. Auth events (2FA changes, password resets) are added in the Phase 7 security review.

## Global Constraints

- All Phase 1 Global Constraints still apply:
  - TS `~6.0.3` strict, no `any`.
  - ESM; import boundaries.
  - Logical CSS only; i18n for all customer copy; no "API", "webhook" or "token" in customer copy.
  - Error body `{ error: { code, message, requestId } }`.
  - Local commits only, with the attribution line.
- Work happens on branch `phase-2-app`, created from `phase-1-foundation`.
- **Routes never receive a raw `Db`.** `AppDeps.getDb` is replaced by `AppDeps.data: DataAccess` (Task 1). `.collection(` outside `packages/core/src/**` is a lint error.
- **Every mutating `/v1` request with a body must be `content-type: application/json`**, otherwise `415 unsupported_media_type` (spec §13). Bodiless POST/DELETE are allowed.
- Better Auth is mounted at `/api/auth/*`. Cookie prefix `autodm`.
- Password minimum length **10**. Email verification is **required** before sign-in.
- Trial: **14 days** from workspace creation. Defaults: 3 accounts, 1,000 events, 200 AI replies (stored as config; only `trialEndsAt` is enforced in Phase 2). **One trial per social account** (`trial_claims`).
- Secrets: `BETTER_AUTH_SECRET` ≥ 32 chars; `TOKEN_ENCRYPTION_KEYS` = comma list `keyId:base64(32 bytes)`, where the first entry is the active key.
- Social tokens: AES-256-GCM, random 12-byte IV, stored `{ keyId, iv, tag, ciphertext }` (base64). Never returned by any endpoint and never logged.
- Dev-only features are refused by env validation outside their allowed stage:
  - `MAIL_DRIVER=dev` only when `STAGE=local`.
  - `ENABLE_MOCK_PROVIDER=true` only when `STAGE` ≠ `prod`.
- Sidebar order (spec §12): Overview · Automations · AI Agent · Inbox · Contacts · Analytics · Connected Accounts · Knowledge Base · Team · Billing · Settings.
  - **Live in Phase 2:** Overview, Connected Accounts, Settings.
  - **All others:** "Soon" badge, rendered as non-link text with `aria-disabled="true"`.
- Customer-facing role labels: Owner, Admin, Agent.

## Review Focus

1. **A member of workspace A requests `/v1/w/<B's slug>/...`.** Expect 404 `not_found`, never 403 (don't reveal that B exists) and never B's data (Task 5 test).
2. **OAuth callback replay or tampering:**
   - reused state → `invalid_state`;
   - state older than 10 min → `invalid_state`;
   - state minted for user X but completed by user Y's session → `invalid_state`;
   - state for workspace A completed after the user lost membership → `not_found`.

   (Task 6 tests.)
3. **The same Instagram account connected to a second workspace.** Rejected `account_in_use`. Reconnecting in the *same* workspace works. A different workspace still in trial whose account already claimed a trial → `trial_already_used` (Task 6 tests).
4. **Dev mailbox or mock provider exposed in a deployed stage.** Env validation refuses `MAIL_DRIVER=dev` with `STAGE=dev|prod`, and `ENABLE_MOCK_PROVIDER=true` with `STAGE=prod`. The routes 404 when the feature is off (Task 2 and Task 4 tests).
5. **A signed-out user deep-links to `/w/x/accounts`.** Redirect to `/sign-in?next=/w/x/accounts`, then return there after sign-in. A signed-in user with no workspace goes to `/welcome` (Task 13 e2e).

---

## File Structure (new or changed)

```
packages/shared/src/api/   auth-config.ts · workspace.ts · accounts.ts · audit.ts · providers.ts
packages/shared/src/       capabilities.ts · roles.ts · timezones.ts
packages/core/src/         env.ts (extended)
  security/                crypto.ts (token encryption) · random.ts
  mail/                    types.ts · dev.ts · smtp.ts · templates.ts · index.ts
  auth/                    auth.ts (createAuth) · index.ts
  data/                    access.ts (DataAccess facade)
  workspaces/              service.ts (lookup membership, settings, overview, trial)
  audit/                   service.ts
  providers/               types.ts · registry.ts · mock.ts
  accounts/                service.ts · oauth-state.ts
  db/                      system.ts (allow-list grows) · indexes.ts (new indexes, crossTenant flag)
apps/api/src/
  http/middleware/         json-body.ts · session.ts · tenant.ts
  http/routes/             auth.ts · auth-config.ts · workspaces.ts · accounts.ts · audit.ts · oauth.ts · dev-mailbox.ts
  deps.ts                  buildDeps(env) shared by local.ts and Lambda handlers
apps/web/src/
  lib/                     auth-client.ts · session.ts · workspace.ts · format.ts
  components/ui/           input · label · textarea · dialog · alert · tabs · avatar · sheet · select · form-field
  features/auth/           AuthLayout · SignUpForm · SignInForm · ForgotForm · ResetForm · TwoFactorForm · GoogleButton
  features/onboarding/     WorkspaceStep · ConnectStep
  features/shell/          AppShell · AppSidebar · nav.ts · WorkspaceSwitcher · UserMenu · TrialBanner
  features/overview/       SetupChecklist
  features/accounts/       AccountCard · ConnectAccountDialog · DisconnectDialog
  features/settings/       WorkspaceSettings · SecuritySettings · TwoFactorSetup · ActivityLog
  routes/                  sign-in · sign-up · verify-email · forgot-password · reset-password · two-factor
                           welcome · app · oauth/mock · dev/mailbox
                           w/$workspace/route.tsx (layout + guard) · index · accounts · settings
tests/e2e/                 server.ts (memory Mongo + API) · app-journey.spec.ts
```

---

### Task 1: Phase 1 carry-overs and the data facade

**Files:**
- Modify: `apps/api/src/http/types.ts`, `apps/api/src/http/app.ts`, `apps/api/src/http/routes/spike.ts`, `apps/api/src/local.ts`, `apps/api/src/handlers/api.ts`, `.gitignore`, `apps/web/src/i18n/locales/en.json`, `docs/architecture.md`, `docs/env.md`, `apps/web/src/routes/spike.tsx`, `eslint.config.js`
- Create: `packages/core/src/data/access.ts`, `apps/api/src/http/middleware/json-body.ts`, `apps/api/src/deps.ts`, `apps/web/.env.development`
- Test: `packages/core/src/data/access.test.ts`, `apps/api/src/http/app.test.ts` (extend)

**Interfaces:**
- Produces:
  - `interface DataAccess { forOrg(orgId: ObjectId): TenantScope; system<T extends Document>(name: SystemCollectionName): Collection<T>; db(): Promise<Db> /* core-internal; routes must not call */ }`.
  - `createDataAccess(getDb: () => Promise<Db>): Promise<DataAccess>`.
  - `AppDeps` becomes `{ env; logger; data: DataAccess; queue; auth: Auth /* Task 4 */ }`. Until Task 4, `auth` is optional.
  - `buildDeps(env: Env, logger: Logger, queue: JobQueue): Promise<AppDeps>` in `apps/api/src/deps.ts`.
  - `requireJsonBody()` middleware: for POST/PUT/PATCH/DELETE with `content-length > 0` or a `transfer-encoding` header, a content type other than `application/json` → 415 `unsupported_media_type`.
- ESLint: `no-restricted-syntax` with selector `CallExpression[callee.property.name='collection']` in `apps/**`, message "Use DataAccess (forOrg/system)".
- Carry-overs:
  - `apps/web/.env.development` with `VITE_API_URL=http://localhost:8787` and `VITE_ENABLE_SPIKE=true`.
  - `.tanstack/` added to `.gitignore`.
  - Landing copy `landing.benefits.followers.body` → "Ask people to follow you first. When they tap to get the link, AutoDM checks with Instagram before sending it."
  - Docs drift: `ORIGIN_VERIFY_SECRET` is a Lambda env var, not SSM; spike/design chunks ship in production and are runtime-gated.

- [ ] **Step 1: Write failing tests**

```ts
// app.test.ts
const res = await app.request('/v1/spike/pings', { method:'POST', headers:{ Origin: APP_ORIGIN, 'content-type':'text/plain', 'content-length':'2' }, body:'hi' })
expect(res.status).toBe(415); expect((await res.json()).error.code).toBe('unsupported_media_type')
expect((await app.request('/v1/spike/pings', { method:'POST', headers: fromApp })).status).toBe(201)   // bodiless still fine
// access.test.ts
const data = await createDataAccess(async () => db)
await data.forOrg(orgA).collection<Note>('notes').insertOne({ text:'a' })
expect(await data.forOrg(orgB).collection<Note>('notes').countDocuments({})).toBe(0)
expect(() => data.system('notes' as never)).toThrow()
```
- [ ] **Step 2:** Run `npx vitest run --project api --project core`. Expected: FAIL.
- [ ] **Step 3:** Implement the facade, middleware and `buildDeps`; switch spike routes, `local.ts` and the Lambda handlers to `deps.data`; add the lint rule; apply the carry-overs.
- [ ] **Step 4:** Run `npm run lint && npm run typecheck && npm test`. Expected: PASS.
- [ ] **Step 5:** Commit `refactor: data access facade, json body guard, phase 1 carry-overs`.

---

### Task 2: Shared contracts and env for Phase 2

**Files:**
- Create: `packages/shared/src/{capabilities.ts,roles.ts,timezones.ts}`, `packages/shared/src/api/{auth-config.ts,workspace.ts,accounts.ts,audit.ts,providers.ts}`
- Modify: `packages/shared/src/index.ts`, `packages/core/src/env.ts`, `.env.example`, `docs/env.md`
- Test: `packages/shared/src/api/phase2-schemas.test.ts`, `packages/core/src/env.test.ts` (extend)

**Interfaces:**
- Produces (`@autodm/shared`):
  - `CAPABILITIES`: the spec §9.1 list `['oauth','list_posts','comment_webhooks','comment_polling','public_comment_reply','private_reply','dm_in_window','dm_outside_window_tagged','dm_webhooks','follow_status','read_receipts','delivery_receipts'] as const`; `type Capability`.
  - `ROLES = ['owner','admin','member'] as const`; `type Role`; `canManageWorkspace(role: Role): boolean` (owner/admin).
  - `isValidTimeZone(tz: string): boolean`, using `Intl.supportedValuesOf('timeZone')` plus `'UTC'`.
  - `authConfigSchema` → `{ google: boolean; mockProvider: boolean; devMailbox: boolean }`.
  - `workspaceSchema` → `{ id; slug; name; timezone; role: Role; trial: { endsAt: string; daysLeft: number; active: boolean } }`.
  - `workspaceSummarySchema` → `{ id; slug; name; role }`; `workspaceListSchema` → `{ workspaces: WorkspaceSummary[] }`.
  - `updateWorkspaceSchema` → `{ name?: string (1..60 trimmed); timezone?: string (valid tz) }`, with at least one field.
  - `overviewSchema` → `{ checklist: { accountConnected: boolean; automationCreated: boolean; automationTested: boolean; automationActive: boolean }; trial: Workspace['trial']; accounts: number }`.
  - `providerIdSchema = z.enum(['instagram','facebook','whatsapp','youtube','tiktok','linkedin','x','mock'])`.
  - `providerCatalogSchema` → `{ providers: { id; name; available: boolean; reason: string | null }[] }`.
  - `connectedAccountSchema` → `{ id; provider; username; displayName; avatarUrl: string|null; status: 'active'|'expired'|'revoked'|'error'; connectedAt: string; capabilities: Capability[] }`; `accountListSchema` → `{ accounts }`.
  - `connectStartSchema` (request) → `{ provider }`; `connectStartResponseSchema` → `{ url: string }`.
  - `auditEntrySchema` → `{ id; action; actor: { id: string|null; name: string|null }; target: { type; id } | null; meta: Record<string, unknown>; createdAt }`; `auditPageSchema` → `{ items; nextBefore: string | null }`.
- Env additions:
  - `BETTER_AUTH_SECRET` (min 32, required).
  - `TOKEN_ENCRYPTION_KEYS` (required; each entry `id:base64` decoding to 32 bytes).
  - `MAIL_DRIVER` (`dev|smtp`, default `dev`); `MAIL_FROM` (default `AutoDM <no-reply@localhost>`).
  - `SMTP_HOST?`, `SMTP_PORT?` (number, default 465), `SMTP_USER?`, `SMTP_PASS?`, all required when `MAIL_DRIVER=smtp`.
  - `GOOGLE_CLIENT_ID?` and `GOOGLE_CLIENT_SECRET?`: both or neither.
  - `ENABLE_MOCK_PROVIDER` (`true|false`, default `false`).
  - Cross rules: `MAIL_DRIVER=dev` requires `STAGE=local`; `ENABLE_MOCK_PROVIDER=true` forbidden when `STAGE=prod`.
- `.env.example`:
  - Generated-looking local-only values for `BETTER_AUTH_SECRET` and `TOKEN_ENCRYPTION_KEYS`, with a comment "local only, never reuse".
  - `ENABLE_MOCK_PROVIDER=true`.

- [ ] **Step 1: Write failing tests**

```ts
expect(isValidTimeZone('Asia/Dubai')).toBe(true); expect(isValidTimeZone('Mars/Base')).toBe(false)
expect(canManageWorkspace('member')).toBe(false); expect(canManageWorkspace('admin')).toBe(true)
expect(() => updateWorkspaceSchema.parse({})).toThrow()
expect(updateWorkspaceSchema.parse({ name:'  Maya Bakes  ' }).name).toBe('Maya Bakes')
expect(() => updateWorkspaceSchema.parse({ timezone:'Mars/Base' })).toThrow()
// env
expect(() => loadEnv({ ...base, STAGE:'dev', ORIGIN_VERIFY_SECRET: s32, MAIL_DRIVER:'dev' })).toThrow(/MAIL_DRIVER \(Only allowed when STAGE=local\)/)
expect(() => loadEnv({ ...base, STAGE:'prod', ORIGIN_VERIFY_SECRET: s32, MAIL_DRIVER:'smtp', ...smtp, ENABLE_MOCK_PROVIDER:'true' })).toThrow(/ENABLE_MOCK_PROVIDER/)
expect(() => loadEnv({ ...base, TOKEN_ENCRYPTION_KEYS:'k1:short' })).toThrow(/TOKEN_ENCRYPTION_KEYS/)
expect(() => loadEnv({ ...base, GOOGLE_CLIENT_ID:'x' })).toThrow(/GOOGLE_CLIENT_SECRET/)
```
(`base` in env tests gains valid `BETTER_AUTH_SECRET` and `TOKEN_ENCRYPTION_KEYS`.)
- [ ] **Step 2:** Run `npx vitest run --project shared --project core`. Expected: FAIL.
- [ ] **Step 3:** Implement the contracts and env additions; update `.env.example` and `docs/env.md` (the env docs test enforces it).
- [ ] **Step 4:** Run `npm test && npm run typecheck`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(shared,core): phase 2 contracts and env`.

---

### Task 3: Token encryption and mail

**Files:**
- Create: `packages/core/src/security/{crypto.ts,random.ts}`, `packages/core/src/mail/{types.ts,dev.ts,smtp.ts,templates.ts,index.ts}`
- Modify: `packages/core/src/db/system.ts` (allow `dev_mailbox`), `packages/core/src/db/indexes.ts` (TTL 1 day on `dev_mailbox.createdAt`), `packages/core/package.json` (dep `nodemailer@^10`, dev `@types/nodemailer`)
- Test: `packages/core/src/security/crypto.test.ts`, `packages/core/src/mail/mail.test.ts`

**Interfaces:**
- Crypto:
  - `parseKeyring(spec: string): Keyring`, where `Keyring = { active: { id: string; key: Buffer }; byId: Map<string, Buffer> }`.
  - `encryptSecret(plain: string, keyring: Keyring): EncryptedSecret`, where `EncryptedSecret = { keyId: string; iv: string; tag: string; ciphertext: string }` (base64).
  - `decryptSecret(enc: EncryptedSecret, keyring: Keyring): string`: unknown keyId → throws `Error('Unknown encryption key')`.
  - `randomToken(bytes = 32): string` (base64url).
- Mail:
  - `interface Mailer { send(msg: MailMessage): Promise<void> }`, where `MailMessage = { to: string; subject: string; text: string; html: string }`.
  - `class DevMailer implements Mailer`: `constructor(opts: { data: DataAccess; logger: Logger })`. Stores `{ to, subject, text, html, links: string[], createdAt }` in `dev_mailbox` and logs `{ to, subject, links }` at info.
  - `listDevMail(data: DataAccess, opts: { to?: string; limit?: number }): Promise<DevMail[]>`, newest first, limit default 20.
  - `class SmtpMailer implements Mailer`: `constructor(opts: { transport: Pick<Transporter,'sendMail'>; from: string })`; `createSmtpTransport(env)`.
  - `createMailer(env: Env, deps: { data: DataAccess; logger: Logger }): Mailer`.
- Templates:
  - `verifyEmailMessage(opts: { to: string; name: string; url: string }): MailMessage`
  - `resetPasswordMessage(opts: { to: string; name: string; url: string }): MailMessage`

  Plain-language copy, in English, from a template map (i18n later). Each has one link and a line saying it expires (verification 24 h, reset 1 h).

- [ ] **Step 1: Write failing tests**

```ts
const ring = parseKeyring(`k2:${b64(32)},k1:${b64(32)}`); expect(ring.active.id).toBe('k2')
const enc = encryptSecret('IGQV-secret', ring); expect(enc.keyId).toBe('k2'); expect(JSON.stringify(enc)).not.toContain('IGQV-secret')
expect(decryptSecret(enc, ring)).toBe('IGQV-secret')
expect(encryptSecret('x', ring).iv).not.toBe(encryptSecret('x', ring).iv)
expect(() => decryptSecret({ ...enc, tag: flipBit(enc.tag) }, ring)).toThrow()
expect(() => decryptSecret({ ...enc, keyId:'gone' }, ring)).toThrow('Unknown encryption key')
expect(() => parseKeyring('k1:c2hvcnQ=')).toThrow()
// mail
await new DevMailer({ data, logger }).send(verifyEmailMessage({ to:'a@x.test', name:'Ana', url:'http://api/verify?token=t' }))
expect((await listDevMail(data, { to:'a@x.test' }))[0]).toMatchObject({ subject: expect.stringMatching(/confirm/i), links:['http://api/verify?token=t'] })
const sent: unknown[] = []; await new SmtpMailer({ transport:{ sendMail: async (m) => { sent.push(m); return {} } }, from:'AutoDM <a@b.c>' }).send(msg)
expect(sent[0]).toMatchObject({ from:'AutoDM <a@b.c>', to: msg.to, subject: msg.subject })
```
- [ ] **Step 2:** Run `npx vitest run --project core`. Expected: FAIL.
- [ ] **Step 3:** Implement with Node `crypto` (`aes-256-gcm`); links are extracted with `/https?:\/\/[^\s"'<>]+/g` from `text`.
- [ ] **Step 4:** Run `npx vitest run --project core`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(core): token encryption and mailers`.

---

### Task 4: Better Auth in the API

**Files:**
- Create: `packages/core/src/auth/{auth.ts,index.ts}`, `apps/api/src/http/routes/{auth.ts,auth-config.ts,dev-mailbox.ts}`, `apps/api/src/http/middleware/session.ts`
- Modify: `apps/api/src/deps.ts`, `apps/api/src/http/app.ts`, `apps/api/src/http/types.ts`, `packages/core/package.json` (dep `better-auth@^1.7.28`), `packages/core/src/db/indexes.ts`
- Test: `apps/api/src/http/auth.test.ts`

**Interfaces:**
- Consumes: `DataAccess.db()`, `getMongoClient`, `Mailer`, templates, env.
- Produces:
  - `createAuth(opts: { db: Db; client: MongoClient; env: Env; mailer: Mailer; hooks?: OrganizationLifecycleHooks }): Auth`, with `type Auth = ReturnType<typeof createAuth>`.
  - Options:
    - `basePath '/api/auth'`, `baseURL env.API_ORIGIN`, `secret env.BETTER_AUTH_SECRET`, `trustedOrigins [env.APP_ORIGIN]`.
    - `database: mongodbAdapter(db, { client })`.
    - `emailAndPassword { enabled, requireEmailVerification: true, minPasswordLength: 10, revokeSessionsOnPasswordReset: true, sendResetPassword }`.
    - `emailVerification { sendOnSignUp: true, autoSignInAfterVerification: true, expiresIn: 86400, sendVerificationEmail }`.
    - `socialProviders.google` only when configured.
    - `advanced { cookiePrefix: 'autodm', crossSubDomainCookies: COOKIE_DOMAIN ? { enabled: true, domain } : undefined }`.
    - `rateLimit { enabled: env.STAGE !== 'local', storage: 'database' }`.
    - `plugins: [organization({ creatorRole: 'owner', disableOrganizationDeletion: true, schema: { organization: { additionalFields: { timezone: { type: 'string', required: false, defaultValue: 'UTC', input: true }, trialStartedAt: { type: 'date', required: false, input: false }, trialEndsAt: { type: 'date', required: false, input: false } } } }, organizationHooks: { beforeCreateOrganization /* set trial dates, validate timezone */, afterCreateOrganization /* hooks.onCreated */ } }), twoFactor({ issuer: 'AutoDM' })]`.
  - `interface OrganizationLifecycleHooks { onCreated(org: { id: string; slug: string; name: string }, userId: string): Promise<void> }`. Task 5 wires audit through it.
  - `GET|POST /api/auth/*` → `auth.handler(c.req.raw)`, mounted before `/v1` routes. CORS covers it; `requireAppOrigin` does not (Better Auth checks `trustedOrigins`).
  - `GET /v1/auth-config` → `AuthConfig` (`devMailbox` = `MAIL_DRIVER === 'dev'`).
  - `GET /v1/dev/mailbox?to=` → `{ messages: { to, subject, links, createdAt }[] }`; 404 unless `MAIL_DRIVER=dev`.
  - `requireUser` middleware sets `c.var.user: { id: string; name: string; email: string }` and `c.var.session`; no session → 401 `unauthorized`.
- Indexes: none needed for Better Auth collections. The adapter creates its own; register `dev_mailbox` TTL here if not done in Task 3.

- [ ] **Step 1: Write failing tests** (HTTP through `app.request`, real memory Mongo, DevMailer)

```ts
// sign up → verification mail → verify → session cookie
const up = await post('/api/auth/sign-up/email', { name:'Ana', email:'ana@x.test', password:'correct-horse-1', callbackURL:`${APP_ORIGIN}/welcome` })
expect(up.status).toBe(200)
expect((await post('/api/auth/sign-in/email', { email:'ana@x.test', password:'correct-horse-1' })).status).toBe(403)   // unverified
const link = (await listDevMail(data, { to:'ana@x.test' }))[0]!.links[0]!
const verified = await app.request(link.replace(API_ORIGIN, ''), { redirect:'manual' })
expect(verified.status).toBe(302); expect(verified.headers.get('location')).toBe(`${APP_ORIGIN}/welcome`)
const cookie = setCookieHeader(verified); expect(cookie).toMatch(/autodm\.session_token=/)
expect((await get('/v1/me-probe', { cookie })).status).toBe(200)            // test-only route behind requireUser
expect((await get('/v1/me-probe')).status).toBe(401)
// password rules
expect((await post('/api/auth/sign-up/email', { name:'B', email:'b@x.test', password:'short' })).status).toBe(400)
// auth-config
expect(await (await get('/v1/auth-config')).json()).toEqual({ google:false, mockProvider:true, devMailbox:true })
// dev mailbox off → 404 (app built with MAIL_DRIVER=smtp + fake smtp env, STAGE=local)
```
- [ ] **Step 2:** Run `npx vitest run --project api`. Expected: FAIL.
- [ ] **Step 3:** Implement `createAuth`, the routes and `requireUser`; build `auth` in `buildDeps`.
- [ ] **Step 4:** Run `npx vitest run --project api && npm run typecheck`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(auth): better auth with email verification, 2fa and workspaces`.

---

### Task 5: Workspaces, membership guard, audit log

**Files:**
- Create: `packages/core/src/workspaces/service.ts`, `packages/core/src/audit/service.ts`, `apps/api/src/http/middleware/tenant.ts`, `apps/api/src/http/routes/{workspaces.ts,audit.ts}`
- Modify: `packages/core/src/db/system.ts` (allow `organization`, `member`, `user`), `packages/core/src/db/indexes.ts` (`audit_logs` `{orgId:1,_id:-1}`), `apps/api/src/deps.ts` (`hooks.onCreated` → audit `workspace.created`), `apps/api/src/http/app.ts`
- Test: `apps/api/src/http/workspaces.test.ts`, `packages/core/src/audit/service.test.ts`

**Interfaces:**
- Workspaces service:
  - `findMembership(data: DataAccess, slug: string, userId: string): Promise<Membership | null>`, where `Membership = { orgId: ObjectId; slug: string; name: string; timezone: string; role: Role; trialEndsAt: Date }`.
  - `listWorkspaces(data, userId): Promise<WorkspaceSummary[]>`.
  - `updateWorkspace(data, orgId, patch: UpdateWorkspace): Promise<void>`.
  - `trialStatus(trialEndsAt: Date, now?: Date): { endsAt: string; daysLeft: number; active: boolean }`, where `daysLeft = max(0, ceil((endsAt-now)/86400000))`.
  - `getOverview(data, orgId, now?): Promise<Overview>`: `accountConnected` = an active `social_accounts` doc exists; the automation flags are `false` (no automations exist until Phase 4).
- Audit service:
  - `recordAudit(scope: TenantScope, entry: { actorId: string | null; actorType: 'user'|'system'; action: AuditAction; target?: { type: string; id: string }; meta?: Record<string, unknown>; ip?: string; userAgent?: string }): Promise<void>`.
  - `listAudit(data, scope, opts: { before?: string; limit?: number }): Promise<AuditPage>` (limit default 50, max 100; joins actor names from `user`).
  - `type AuditAction = 'workspace.created'|'workspace.updated'|'account.connected'|'account.disconnected'`.
- `requireMember(opts?: { manage?: boolean })`:
  - reads `:workspace`;
  - membership missing → 404 `not_found`;
  - `manage` and the role can't manage → 403 `forbidden`;
  - otherwise sets `c.var.tenant: { orgId: ObjectId; slug; role: Role; scope: TenantScope; membership: Membership }`.
- Routes (all under `requireUser`):
  - `GET /v1/workspaces` → `WorkspaceList`.
  - `GET /v1/w/:workspace` → `Workspace`.
  - `PATCH /v1/w/:workspace` (manage) → `Workspace`, and audits `workspace.updated` with `meta.changed` keys.
  - `GET /v1/w/:workspace/overview` → `Overview`.
  - `GET /v1/w/:workspace/audit?before=&limit=` (manage) → `AuditPage`.
- Creating a workspace stays on Better Auth: `POST /api/auth/organization/create` with `{ name, slug, timezone }`, called by the web client. `beforeCreateOrganization` sets `trialStartedAt = now` and `trialEndsAt = now + 14 days`, and rejects an invalid timezone.

- [ ] **Step 1: Write failing tests**

```ts
// two verified users, each creates a workspace via /api/auth/organization/create
expect((await get(`/v1/w/${slugB}`, { cookie: cookieA })).status).toBe(404)
expect((await get(`/v1/w/${slugB}/overview`, { cookie: cookieA })).status).toBe(404)
const ws = workspaceSchema.parse(await (await get(`/v1/w/${slugA}`, { cookie: cookieA })).json())
expect(ws.role).toBe('owner'); expect(ws.trial.daysLeft).toBe(14); expect(ws.trial.active).toBe(true)
expect((await patch(`/v1/w/${slugA}`, { timezone:'Asia/Dubai' }, { cookie: cookieA })).status).toBe(200)
expect((await patch(`/v1/w/${slugA}`, { timezone:'Mars/Base' }, { cookie: cookieA })).status).toBe(400)
// member (agent) cannot manage: add user C as member of A via auth.api.addMember (server-side) → PATCH 403, GET 200, audit 403
const page = auditPageSchema.parse(await (await get(`/v1/w/${slugA}/audit`, { cookie: cookieA })).json())
expect(page.items.map(i => i.action)).toEqual(['workspace.updated', 'workspace.created'])
expect(page.items[0]!.actor.name).toBe('Ana')
expect(trialStatus(new Date('2026-12-12T00:00:00Z'), new Date('2026-12-11T23:00:00Z')).daysLeft).toBe(1)
expect(trialStatus(new Date('2026-12-12T00:00:00Z'), new Date('2026-12-13T00:00:00Z'))).toMatchObject({ daysLeft:0, active:false })
```
- [ ] **Step 2:** Run `npx vitest run --project api --project core`. Expected: FAIL.
- [ ] **Step 3:** Implement the services, middleware, routes and the creation hook wiring.
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5:** Commit `feat(api): workspaces, membership guard and activity log`.

---

### Task 6: Provider registry, mock Instagram, connected accounts

**Files:**
- Create: `packages/core/src/providers/{types.ts,registry.ts,mock.ts}`, `packages/core/src/accounts/{service.ts,oauth-state.ts}`, `apps/api/src/http/routes/{accounts.ts,oauth.ts}`
- Modify: `packages/core/src/db/indexes.ts` (add `crossTenant` flag + indexes below), `packages/core/src/db/system.ts` (allow `oauth_states`, `trial_claims`), `apps/api/src/http/app.ts`
- Test: `packages/core/src/providers/mock.test.ts`, `apps/api/src/http/accounts.test.ts`, `packages/core/src/db/indexes.test.ts` (extend)

**Interfaces:**
- Provider types:
  - `interface ConnectedIdentity { providerAccountId: string; username: string; displayName: string; avatarUrl: string | null; accessToken: string; tokenExpiresAt: Date | null; scopes: string[] }`.
  - `interface OAuthProvider { id: ProviderId; name: string; capabilities(): Capability[]; authorizationUrl(opts: { state: string; redirectUri: string }): string; exchangeCode(opts: { code: string; redirectUri: string }): Promise<ConnectedIdentity>; revoke(accessToken: string): Promise<void> }`. This is the Phase 2 subset of spec §9.1's `SocialProvider`.
- Registry: `providerCatalog(env): ProviderCatalog`. Instagram, Facebook, WhatsApp, YouTube, TikTok, LinkedIn and X are `available: false`, with a plain reason ("Arrives in stage 3" for Instagram/Facebook, "Coming later" for the others). `mock` is listed only when `ENABLE_MOCK_PROVIDER` is true, with name "Test Instagram (practice account)". `getProvider(env, id): OAuthProvider` throws `NotFoundError` for unavailable providers.
- Mock provider:
  - `authorizationUrl` → `${APP_ORIGIN}/oauth/mock?state=…&redirect_uri=…`; the web consent page is built in Task 10.
  - `exchangeCode({ code })`: the code format is `mock_<username>` with username `[a-z0-9._]{3,30}`. Returns identity `providerAccountId = 'mock:' + username`, a token `randomToken()`, an expiry 60 days out, and Instagram scopes. Anything else → `ValidationError`.
  - `capabilities()` returns the Instagram set from spec §9.2: `oauth, list_posts, comment_webhooks, public_comment_reply, private_reply, dm_in_window, dm_webhooks, follow_status`.
- OAuth state:
  - `createOAuthState(data, { orgId, userId, provider }): Promise<string>` → random 32-byte token stored in `oauth_states` `{ _id: token, orgId, userId, provider, expiresAt: now+10min }` (TTL index on `expiresAt`).
  - `consumeOAuthState(data, token, userId, now?): Promise<{ orgId: ObjectId; provider: ProviderId } | null>`: `findOneAndDelete` with `{ _id: token, userId, expiresAt: { $gt: now } }`.
- Accounts service:
  - `startConnect(...)`: requires the provider to be available → returns the URL.
  - `completeConnect(deps, { orgId, userId, provider, identity })`. It:
    - checks `trial_claims`: a claim by a different org while this org is in trial (no subscription exists yet) → `AppError('trial_already_used', 409)`;
    - inserts into `social_accounts` (tenant) with the encrypted token; a unique `(provider, providerAccountId)` violation by another org → `AppError('account_in_use', 409)`; if this org already has it, updates profile and token and sets `status: 'active'`;
    - upserts `trial_claims { provider, providerAccountId, orgId, claimedAt }`;
    - audits `account.connected`.
  - `listAccounts(scope)` → `ConnectedAccount[]` (never the token).
  - `disconnect(deps, scope, id, actorId)` → `provider.revoke` (best effort, logged) → delete → audit `account.disconnected`; unknown id → 404.
- Indexes (`IndexSpec` gains `crossTenant?: { reason: string }`, which exempts it from the orgId-first rule):
  - `social_accounts`: `{ provider:1, providerAccountId:1 }` unique, `crossTenant` with reason "an account may belong to one workspace only"; and `{ orgId:1, provider:1 }`.
  - `trial_claims`: `{ provider:1, providerAccountId:1 }` unique (system).
  - `oauth_states`: `{ expiresAt:1 }` TTL 0 (system).
- Routes:
  - `GET /v1/w/:workspace/providers` → `ProviderCatalog`.
  - `GET /v1/w/:workspace/accounts` → `AccountList`.
  - `POST /v1/w/:workspace/accounts/connect` (manage, JSON `{provider}`) → `{ url }`.
  - `DELETE /v1/w/:workspace/accounts/:id` (manage) → 204.
  - `GET /v1/oauth/:provider/callback?code&state|error` (`requireUser`):
    - `error` present → 302 `${APP_ORIGIN}/w/${slug}/accounts?connect=cancelled` (slug from the consumed state);
    - invalid state → 302 `${APP_ORIGIN}/app?connect=invalid_state`;
    - lost membership → 302 `/app?connect=not_found`;
    - otherwise success → `?connect=connected`, or an error code such as `?connect=account_in_use` / `trial_already_used`.

    It redirects instead of returning JSON because the browser arrives here by navigation.

- [ ] **Step 1: Write failing tests**

```ts
// full flow as user A (owner of A)
const { url } = connectStartResponseSchema.parse(await (await post(`/v1/w/${slugA}/accounts/connect`, { provider:'mock' }, { cookie: cookieA })).json())
const state = new URL(url).searchParams.get('state')!
const cb = await get(`/v1/oauth/mock/callback?code=mock_maya.bakes&state=${state}`, { cookie: cookieA, redirect:'manual' })
expect(cb.headers.get('location')).toBe(`${APP_ORIGIN}/w/${slugA}/accounts?connect=connected`)
const list = accountListSchema.parse(await (await get(`/v1/w/${slugA}/accounts`, { cookie: cookieA })).json())
expect(list.accounts[0]).toMatchObject({ provider:'mock', username:'maya.bakes', status:'active' }); expect(JSON.stringify(list)).not.toMatch(/token|ciphertext/i)
const raw = await rawSocialAccount(db, 'mock:maya.bakes'); expect(raw.token.ciphertext).toBeTruthy(); expect(JSON.stringify(raw)).not.toContain(identity.accessToken)
// replay / expiry / other user
expect((await get(`/v1/oauth/mock/callback?code=mock_maya.bakes&state=${state}`, { cookie: cookieA, redirect:'manual' })).headers.get('location')).toBe(`${APP_ORIGIN}/app?connect=invalid_state`)
// state minted by A completed with B's cookie → invalid_state; state with expiresAt in the past → invalid_state
// same account into workspace B (B in trial) → location ends with connect=account_in_use
// disconnect in A, then connect maya.bakes in B → connect=trial_already_used
// disconnect in A, reconnect in A → connected
// agent (member) POST connect → 403; providers catalog lists instagram available:false with reason
expect(() => assertTenantIndexes([{ collection:'c', key:{ a:1 }, options:{ name:'x' }, tenant:true, crossTenant:{ reason:'r' } }])).not.toThrow()
```
- [ ] **Step 2:** Run `npx vitest run --project api --project core`. Expected: FAIL.
- [ ] **Step 3:** Implement the providers, state, service and routes.
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5:** Commit `feat: connected accounts with mock instagram provider`.

---

### Task 7: Web foundations: UI primitives, forms, auth client, session

**Files:**
- Create: `apps/web/src/components/ui/{input,label,textarea,dialog,alert,tabs,avatar,sheet,select,form-field}.tsx`, `apps/web/src/lib/{auth-client.ts,session.ts,workspace.ts,format.ts}`
- Modify: `apps/web/package.json` (deps `better-auth@^1.7.28`, `react-hook-form@^7.92`, `@hookform/resolvers@^5`, `qrcode@^1.5`, dev `@types/qrcode`), `apps/web/src/i18n/locales/en.json`
- Test: `apps/web/src/lib/session.test.ts`, `apps/web/src/components/ui/form-field.test.tsx`

**Interfaces:**
- `authClient = createAuthClient({ baseURL: API_BASE_URL, basePath: '/api/auth', plugins: [organizationClient(), twoFactorClient({ onTwoFactorRedirect })] })` from `better-auth/react`; `fetchOptions.credentials = 'include'`.
- Session:
  - `sessionQuery = queryOptions({ queryKey: ['session'], queryFn: getSessionOrNull, staleTime: 60_000 })`.
  - `getSessionOrNull(): Promise<{ user: { id; name; email; twoFactorEnabled: boolean } } | null>`.
  - `requireSession(ctx: { queryClient; location }): Promise<Session>`: throws `redirect({ to: '/sign-in', search: { next: location.href } })` when signed out.
  - `safeNext(next: unknown): string`: only same-origin paths starting with `/` and not `//`; otherwise `/app`.
- Workspace:
  - `workspaceQuery(slug)`, `workspacesQuery`, `overviewQuery(slug)`, `accountsQuery(slug)`, `providersQuery(slug)`, `auditQuery(slug)`.
  - `slugify(name: string): string`: lowercase ASCII, `-` separated, 3–40 chars, plus a random 4-char suffix when the result is shorter than 3 or has no ASCII characters.
- `<FormField>`: label + control + error/hint, wired with `aria-describedby`/`aria-invalid`; errors come from react-hook-form.
- Formatting:
  - `formatRelativeDays(daysLeft: number, t)` → "14 days left" / "Last day" / "Ended".
  - `formatDateTime(iso, locale)`.

- [ ] **Step 1: Write failing tests**

```ts
expect(safeNext('/w/a/accounts')).toBe('/w/a/accounts'); expect(safeNext('//evil.test')).toBe('/app'); expect(safeNext('https://evil.test')).toBe('/app'); expect(safeNext(undefined)).toBe('/app')
expect(slugify('Maya Bakes & Co.')).toBe('maya-bakes-co'); expect(slugify('مخبز')).toMatch(/^workspace-[a-z0-9]{4}$/)
render(<FormField label="Email" error="Enter an email address"><input /></FormField>)
expect(screen.getByRole('textbox')).toHaveAccessibleDescription('Enter an email address'); expect(screen.getByRole('textbox')).toHaveAttribute('aria-invalid','true')
```
- [ ] **Step 2:** Run `npx vitest run --project web`. Expected: FAIL.
- [ ] **Step 3:** Implement the primitives (shadcn source, logical properties only), the client, the session and the query helpers.
- [ ] **Step 4:** Run `npx vitest run --project web && npm run typecheck`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(web): ui primitives, forms, auth client and session`.

---

### Task 8: Auth pages

**Files:**
- Create: `apps/web/src/features/auth/*`, `apps/web/src/routes/{sign-in,sign-up,verify-email,forgot-password,reset-password,two-factor}.tsx`
- Modify: `apps/web/src/marketing/pages/LandingPage.tsx` (header: "Sign in", "Create account" links; status pill → "Try it free for 14 days" CTA), `en.json`
- Test: `apps/web/src/features/auth/auth-forms.test.tsx`

**Behavior:**
- **Sign up:** name, email, password (≥ 10 chars, with a strength hint), then `authClient.signUp.email({ ..., callbackURL: APP_ORIGIN + '/welcome' })` → navigate to `/verify-email?email=…`.
- **Verify email:** "Check your inbox". Resend button with a 60 s cooldown (`authClient.sendVerificationEmail`). In dev, it shows a link "Open the test inbox" when `devMailbox`.
- **Sign in:** email, password, "Forgot password?" link.
  - Unverified → an inline message with a resend action.
  - 2FA → `/two-factor?next=`.
  - Success → `safeNext(next)`.
- **Google button:** only when `authConfig.google`.
- **Forgot password:** always shows the same confirmation (no account enumeration). **Reset password:** token from the URL, new password ×2.
- **Two-factor:** 6-digit code, with a "Use a backup code" toggle.
- Signed-in users visiting sign-in, sign-up or forgot-password are redirected to `/app`.
- **Copy:** plain, sentence case. Errors say what happened and what to do, e.g. "That email or password isn't right. Try again or reset your password."

- [ ] **Step 1: Write failing tests** (render with a mocked `authClient` module)

```ts
await user.click(screen.getByRole('button', { name: en.auth.signUp.submit }))
expect(await screen.findByText(en.auth.errors.passwordTooShort)).toBeVisible()
// valid submit → signUp.email called with callbackURL ending '/welcome' and router navigated to /verify-email?email=ana%40x.test
// forgot: success and "user not found" both render en.auth.forgot.sent
// sign-in with twoFactorRedirect → navigates to /two-factor?next=%2Fw%2Fa
// GoogleButton absent when authConfig.google=false
```
- [ ] **Step 2:** Run `npx vitest run --project web`. Expected: FAIL.
- [ ] **Step 3:** Implement the pages and the landing CTAs. Use the `frontend-design` skill: a centered narrow card, the AutoDM wordmark, and the same tokens as the landing.
- [ ] **Step 4:** Run `npx vitest run --project web`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(web): sign up, sign in, verification, password reset, 2fa`.

---

### Task 9: App shell and Overview

**Files:**
- Create: `apps/web/src/features/shell/*`, `apps/web/src/features/overview/SetupChecklist.tsx`, `apps/web/src/routes/app.tsx`, `apps/web/src/routes/w/$workspace/{route.tsx,index.tsx}`
- Test: `apps/web/src/features/shell/sidebar.test.tsx`, `apps/web/src/features/overview/checklist.test.tsx`

**Behavior:**
- **`/app`:** requires a session. With no workspaces → `/welcome`; otherwise → `/w/<first or last-used slug>` (last used is kept in localStorage via try/catch).
- **`/w/$workspace` layout:** `beforeLoad` → `requireSession` + `ensureQueryData(workspaceQuery)`; a 404 → `/app`.
- **Desktop shell:** a sidebar fixed at 248 px with the wordmark, the workspace switcher (dropdown of `workspacesQuery` + "New workspace" → `/welcome?new=1`), and the nav in spec order with lucide icons. The bottom of the sidebar has the trial pill ("12 days left in your trial") and the user menu (name, email, theme submenu, sign out).
- **Mobile (< 768 px):** a top bar with a menu button opening the sidebar in a `Sheet`.
- **Live nav items** (Overview, Connected Accounts, Settings) are `<Link>`s with an active state. Soon items are `<span aria-disabled="true">` with a "Soon" badge and a tooltip "Arrives in a later update".
- **Overview:** greeting ("Good morning, Ana"); `SetupChecklist` with 4 steps from `overviewQuery`. Step 1 links to Connected Accounts; steps 2–4 show "Available in stage 4" (no link). Below it, a "Connected accounts" summary card.
- **Trial banner** when ≤ 3 days are left or the trial has ended.

- [ ] **Step 1: Write failing tests**

```ts
// sidebar.test.tsx
const items = within(nav).getAllByRole('listitem').map(li => li.textContent)
expect(items).toEqual(expect.arrayContaining([expect.stringContaining('Overview'), expect.stringContaining('Inbox')]))
expect(screen.getByText('Inbox').closest('[aria-disabled="true"]')).not.toBeNull(); expect(screen.queryByRole('link', { name: /Inbox/ })).toBeNull()
expect(screen.getByRole('link', { name: /Connected accounts/ })).toHaveAttribute('href', '/w/maya/accounts')
// order matches spec §12 list exactly
// checklist.test.tsx: accountConnected:false → step 1 has link "Connect Instagram"; true → shows done state (check icon + "Done" sr text); automation steps have no links
```
- [ ] **Step 2:** Run `npx vitest run --project web`. Expected: FAIL.
- [ ] **Step 3:** Implement with the `frontend-design` skill: Linear-like density, calm surfaces, one accent, honest empty states.
- [ ] **Step 4:** Run `npx vitest run --project web`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(web): app shell, sidebar and overview`.

---

### Task 10: Onboarding and mock consent page

**Files:**
- Create: `apps/web/src/features/onboarding/*`, `apps/web/src/routes/welcome.tsx`, `apps/web/src/routes/oauth/mock.tsx`
- Test: `apps/web/src/features/onboarding/onboarding.test.tsx`

**Behavior:**
- **`/welcome`** requires a session; a user who already has a workspace and no `?new=1` → `/app`.
  - **Step 1 "Name your workspace":** name, timezone (prefilled from `Intl.DateTimeFormat().resolvedOptions().timeZone`), then `authClient.organization.create({ name, slug: slugify(name), timezone })`. A slug conflict retries once with a random suffix.
  - **Step 2 "Connect Instagram":** uses the provider catalog. Real Instagram shows "Arrives in stage 3" (disabled with the reason). In dev, "Test Instagram (practice account)" → POST connect → `window.location = url`.
  - "Skip for now" → `/w/<slug>`.
  - Shows step 2 of 2 progress.
- **`/oauth/mock`** (only when `authConfig.mockProvider`, otherwise not-found):
  - Looks like a consent screen: "Test Instagram would like to connect to AutoDM", a username field (default `demo.creator`), and the permissions list in plain words (read comments, reply to comments, send messages).
  - **Allow** → `location = redirect_uri + '?code=mock_<username>&state=…'`; **Cancel** → `?error=access_denied&state=…`.
  - Shows a banner: "Practice account for testing. Nothing is sent to Instagram."
- **Connected Accounts page** handles `?connect=…` with a toast/alert mapping each code to plain copy:
  - `connected`: "Instagram connected."
  - `cancelled`: "Connection cancelled."
  - `account_in_use`: "This account is already connected to another workspace."
  - `trial_already_used`: "This account already used its free trial. Choose a plan to connect it here."
  - `invalid_state`: "That link expired. Try connecting again."

- [ ] **Step 1: Write failing tests**

```ts
// workspace step submits organization.create with slugify(name) and timezone; on success advances to step 2
// connect step: instagram button disabled with reason text; mock button calls POST /v1/w/:slug/accounts/connect and assigns window.location to returned url
// mock consent: Allow builds `${redirect_uri}?code=mock_demo.creator&state=S`; invalid username shows error and does not navigate
```
- [ ] **Step 2:** Run `npx vitest run --project web`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npx vitest run --project web`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(web): onboarding and practice instagram connection`.

---

### Task 11: Connected Accounts and Settings

**Files:**
- Create: `apps/web/src/features/accounts/*`, `apps/web/src/features/settings/*`, `apps/web/src/routes/w/$workspace/{accounts.tsx,settings.tsx}`, `apps/web/src/routes/dev/mailbox.tsx`
- Test: `apps/web/src/features/accounts/accounts.test.tsx`, `apps/web/src/features/settings/settings.test.tsx`

**Behavior:**
- **Connected Accounts:**
  - Account cards: avatar (initial fallback), `@username`, platform, status badge, connected date, and an expandable "What this account can do" list mapping each capability to plain words (`capabilities.*` keys in `en.json`).
  - **Disconnect** (owner/admin) opens a confirm dialog that names the account: "Disconnect @maya.bakes? Automations on this account will stop." → DELETE → toast.
  - An "Add account" button opens `ConnectAccountDialog` with the catalog.
  - Empty state: "Connect your Instagram account to start replying to comments automatically." plus a button.
  - Agents see the list without buttons.
- **Settings** has tabs via search param `?tab=workspace|security|activity`:
  - **Workspace** (owner/admin editable, agents read-only): name and timezone, Save → PATCH → toast "Changes saved".
  - **Security:**
    - "Change password" (current/new).
    - "Two-step sign-in": enable → password prompt → QR code (`qrcode` → data URL) + manual key → 6-digit verify → backup codes shown once with copy/download.
    - Disable requires the password.
  - **Activity** (owner/admin): a table (When, Who, What) with "Load more" (`nextBefore`). Plain sentences for each action, e.g. "Ana connected @maya.bakes".
- **`/dev/mailbox`** (DEV only, `devMailbox` true): the latest emails with subject, recipient and clickable links. It's how the owner verifies email locally.

- [ ] **Step 1: Write failing tests**

```ts
// accounts: renders card '@maya.bakes'; disconnect dialog text contains '@maya.bakes'; confirm calls DELETE /v1/w/maya/accounts/<id>; agent role → no 'Disconnect' button
// settings: timezone select lists 'Asia/Dubai'; save calls PATCH with only changed fields; agent sees disabled inputs and no Save
// activity: renders "Ana connected @maya.bakes" for account.connected with meta.username; Load more passes before=<last id>
```
- [ ] **Step 2:** Run `npx vitest run --project web`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npx vitest run --project web`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(web): connected accounts and settings`.

---

### Task 12: Infra wiring and docs

**Files:**
- Modify: `infra/lib/api-stack.ts`, `infra/bin/autodm.ts`, `infra/test/api-stack.test.ts`, `docs/{env.md,api.md,data-model.md,architecture.md,deployment.md}`, `README.md`

**Interfaces:**
- Stack props gain `mailFrom: string`, `smtpHost: string`, `smtpUser: string`, `smtpPort?: number`, `enableMockProvider: boolean`. The Lambda env gets `MAIL_DRIVER=smtp`, `MAIL_FROM`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER` and `ENABLE_MOCK_PROVIDER`. The secrets `BETTER_AUTH_SECRET`, `TOKEN_ENCRYPTION_KEYS`, `SMTP_PASS` and Google credentials come from SSM `/autodm/<stage>/` (no code change; documented).
- Docs:
  - `api.md`: every new endpoint with its auth and role.
  - `data-model.md`: the Better Auth collections; `social_accounts`, `trial_claims`, `oauth_states`, `audit_logs`, `dev_mailbox` with indexes; the `crossTenant` index rule.
  - README "Try the app locally": the URL list and the dev-mailbox tip.

- [ ] **Step 1: Write failing test**

```ts
t.hasResourceProperties('AWS::Lambda::Function', { Environment: { Variables: Match.objectLike({ MAIL_DRIVER:'smtp', ENABLE_MOCK_PROVIDER:'false', MAIL_FROM:'AutoDM <no-reply@example.test>' }) } })
expect(JSON.stringify(t.toJSON())).not.toMatch(/BETTER_AUTH_SECRET|TOKEN_ENCRYPTION_KEYS|SMTP_PASS/)   // secrets only via SSM
```
- [ ] **Step 2:** Run `npx vitest run --project infra`. Expected: FAIL.
- [ ] **Step 3:** Implement and update the docs.
- [ ] **Step 4:** Run `npx vitest run --project infra && npm test` (env docs test included). Expected: PASS.
- [ ] **Step 5:** Commit `feat(infra): phase 2 env wiring; docs`.

---

### Task 13: End-to-end journey and final checks

**Files:**
- Create: `tests/e2e/server.ts`, `tests/e2e/app-journey.spec.ts`
- Modify: `playwright.config.ts` (two webServers: `node --import tsx tests/e2e/server.ts` on 8788 with a memory replica set, DevMailer, mock provider and `APP_ORIGIN=http://localhost:4173`; the web preview built with `VITE_API_URL=http://localhost:8788`)

**Journey (one test, serial):**
1. `/` → "Create account" → sign up as Ana → "Check your inbox".
2. Fetch the link from `GET http://localhost:8788/v1/dev/mailbox?to=…` → open it → lands on `/welcome`.
3. Name the workspace "Maya Bakes" → timezone prefilled → continue.
4. Connect "Test Instagram" → consent page → Allow → Connected Accounts shows `@demo.creator` with the "Instagram connected." alert.
5. Overview → checklist step 1 done; the trial pill shows "14 days left".
6. The Inbox sidebar item is not a link and shows "Soon".
7. Settings → Workspace → change the timezone → "Changes saved" → Activity shows "Ana changed workspace settings" and "Ana connected @demo.creator".
8. Sign out → visit `/w/<slug>/accounts` → redirected to `/sign-in?next=…` → sign in → back on Accounts.
9. A second user (Bob) signs up, verifies, creates a workspace, and visits Ana's `/w/<slug>` → redirected to `/app` (lands in their own workspace).

- [ ] **Step 1:** Write the journey spec. Run `npm run e2e`. Expected: the new spec FAILS on the first missing UI piece (or passes only after Tasks 7–11 exist; if run after them, the TDD red comes from writing the spec before `server.ts` exists).
- [ ] **Step 2:** Implement `server.ts` and the Playwright config.
- [ ] **Step 3:** Run `npm run lint && npm run typecheck && npm test && VITE_API_URL=http://localhost:8787 npm run build && npm run e2e`. Expected: all PASS.
- [ ] **Step 4:** Commit `test(e2e): full app journey`.
