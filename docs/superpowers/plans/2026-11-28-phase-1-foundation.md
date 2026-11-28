# Phase 1 — Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the Vite template with the AutoDM monorepo. Deliver a working local stack (static web app + Hono API + inline queue + Mongo), the Lambda/SQS/CloudFront infrastructure code, and a deploy spike. The spike proves that cross-subdomain cookies and SQS → worker latency work on Hostinger + AWS.

**Architecture:** npm-workspaces monorepo:
- `packages/shared`: browser-safe Zod contracts.
- `packages/core`: server-only env, logging, errors, Mongo with mandatory tenant scoping, queue abstraction.
- `apps/api`: Hono app, runnable as a local Node server or as Lambda handlers.
- `apps/web`: Vite + React SPA with prerendered marketing HTML for Hostinger.
- `infra`: AWS CDK with SQS + DLQ, API/worker Lambdas, CloudFront → Function URL.

**Tech Stack:** TypeScript 6.0, React 19.3, Vite 8, TanStack Router 1.170 + Query 5, Tailwind 4.3 + shadcn/ui, i18next, Hono 4.13, Zod 4, mongodb driver 7, pino 10, Vitest 5 + mongodb-memory-server 11, Playwright 1.65, AWS CDK 2.278, AWS SDK v3.

**Spec:** `docs/superpowers/specs/2026-11-28-autodm-design.md` (§5 decisions, §6 runtime, §7 folders, §8.1 tenancy, §12 UI/perf, §13 security, §15 deployment, §16 Phase 1 row).

## Global Constraints

- Node ≥ 22 (`engines`), ESM everywhere (`"type": "module"`), npm workspaces (no pnpm/yarn).
- **TypeScript `~6.0.3`**: typescript-eslint 8.74 requires `<6.1.0`, so do not install TS 7.
- tsconfig: `strict`, `noUncheckedIndexedAccess`, `verbatimModuleSyntax`, `moduleResolution: "bundler"`, `target: "ES2023"`.
- ESLint: `@typescript-eslint/no-explicit-any: error`.
- Package names: `@autodm/shared`, `@autodm/core`, `@autodm/api`, `@autodm/web`, `@autodm/infra`. Internal packages are consumed as TS source (`exports` → `./src/*.ts`, no build step).
- Import boundaries (ESLint `@typescript-eslint/no-restricted-imports`):
  - `apps/web` must not import `@autodm/core`, `@autodm/api` or `mongodb`.
  - Value imports from `mongodb` are allowed only in `packages/core/src/db/**` (`allowTypeImports: true`).
- Customer-facing UI copy comes from i18n catalogs (`apps/web/src/i18n/locales/en.json`), in plain language. Never use the words "API", "webhook" or "token" in customer copy (dev/spike pages exempt).
- Web styling uses logical direction utilities only. Banned class prefixes: `ml-`, `mr-`, `pl-`, `pr-`, `left-`, `right-`, `text-left`, `text-right`, `border-l`, `border-r`, `rounded-l`, `rounded-r`, `float-left`, `float-right`.
- Secrets never logged, never in the web bundle. Error responses never include stack traces.
- Mongo: one cached client per URI, `maxPoolSize: 3`. Tenant docs carry `orgId: ObjectId`; tenant indexes lead with `orgId`.
- Queue:
  - SQS `DelaySeconds` max **900**.
  - Backoff: full jitter, base **10 s**, cap **900 s**.
  - DLQ `maxReceiveCount` **6**.
  - Worker event source: batch **10**, `maxConcurrency` **10**, `reportBatchItemFailures: true`.
  - Queue visibility timeout = 6 × worker timeout (worker timeout 60 s → **360 s**).
- Lambda: `arm64`; the newest `lambda.Runtime.NODEJS_*_X` (≥ 22) exported by the installed aws-cdk-lib; no VPC; log retention `ONE_MONTH`; `@aws-sdk/*` external in bundles.
- API error body: `{ "error": { "code": string, "message": string, "requestId": string } }`.
- Commits go to the local git repo only (no remote, no push). Commit message style: Conventional Commits, ending with the attribution line `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Bad or missing env vars in a deployed Lambda.** Cold start must fail with an error naming the bad variables and why, never their values (Task 2 test `EnvError lists names but never values`).
2. **Tenant filter bypass.** `orgId` inside `$or`/nested filters, `$set: { orgId }`, or `$lookup`/`$unionWith` in a pipeline must be rejected with `TenantViolationError` (Task 3 tests).
3. **Credentialed CORS.** Only the exact `APP_ORIGIN` is echoed with `Access-Control-Allow-Credentials: true`, never `*`. A mutating request without the app `Origin` → 403 (Task 5 tests).
4. **Bypassing CloudFront by calling the Function URL directly.** A missing or wrong `x-origin-verify` header → 403, compared in constant time (Task 5 test).
5. **Hard refresh on a deep SPA link on Hostinger** (`/w/x/automations`) must serve `app.html`, while `/` stays the prerendered marketing HTML (Task 8 tests on the generated `.htaccess` + preview fallback e2e).

---

## File Structure

```
package.json · tsconfig.base.json · eslint.config.js · vitest.config.ts · playwright.config.ts
.gitignore · .nvmrc · .editorconfig · .prettierrc.json · .env.example · .github/workflows/ci.yml
packages/shared/src/  index.ts · i18n.ts · api/{health,errors,spike}.ts (+ *.test.ts)
packages/core/src/    env.ts · log.ts · errors.ts
                      db/{client,tenant,system,indexes,ensure-indexes.cli}.ts
                      queue/{types,backoff,inline,sqs}.ts · spike/ping.ts
                      testing/{mongo-global-setup,mongo}.ts
apps/api/src/         http/{app.ts, middleware/{request-id,origin-verify,cors,app-origin,errors}.ts,
                      routes/{health,spike}.ts} · jobs.ts · local.ts · bootstrap.ts
                      handlers/{api,worker}.ts
apps/api/scripts/     dev-mongo.ts
apps/web/             index.html · vite.config.ts · components.json · public/favicon.svg
                      htaccess.template · scripts/prerender.ts
apps/web/src/         main.tsx · router.tsx · routeTree.gen.ts (generated)
                      routes/{__root,index,spike}.tsx · routes/dev/design.tsx
                      styles/app.css · theme/{theme.ts,ThemeProvider.tsx,ThemeToggle.tsx,no-flash.ts}
                      i18n/{index.ts,locales/en.json} · lib/{api.ts,cn.ts}
                      components/ui/{button,card,badge,skeleton,separator,dropdown-menu}.tsx
                      marketing/{pages/LandingPage.tsx,render.tsx,paths.ts}
infra/                bin/autodm.ts · lib/api-stack.ts · test/api-stack.test.ts · cdk.json
tests/e2e/            smoke.spec.ts
docs/                 architecture.md · env.md · data-model.md · capability-matrix.md · api.md
                      deployment.md · meta-app-setup.md · README.md (root)
```

---

### Task 1: Monorepo reset, tooling, shared contracts

**Files:**
- Delete: `src/`, `public/`, `index.html`, `vite.config.js`, `eslint.config.js`, `package-lock.json`, `node_modules/`, `README.md` (rewritten in Task 10)
- Create: root `package.json`, `tsconfig.base.json`, `eslint.config.js`, `vitest.config.ts`, `.gitignore`, `.nvmrc` (`22`), `.editorconfig`, `.prettierrc.json`, `.github/workflows/ci.yml`
- Create: `packages/shared/{package.json,tsconfig.json,vitest.config.ts}`, `packages/shared/src/{index.ts,i18n.ts,api/health.ts,api/errors.ts,api/spike.ts}`
- Test: `packages/shared/src/i18n.test.ts`, `packages/shared/src/api/schemas.test.ts`

**Interfaces:**
- Produces (`@autodm/shared`):
  - `SUPPORTED_LOCALES = ['en','ar'] as const`; `type Locale`; `ENABLED_LOCALES: readonly Locale[] = ['en']`; `DEFAULT_LOCALE: Locale = 'en'`; `isRtl(locale: Locale): boolean`
  - `healthResponseSchema` → `{ status: 'ok'; version: string; time: string /* ISO datetime */ }`, `type HealthResponse`
  - `apiErrorSchema` → `{ error: { code: string; message: string; requestId: string } }`, `type ApiErrorBody`
  - `spikePingCreatedSchema` → `{ id: string }`; `spikePingSchema` → `{ id: string; sentAt: string; processedAt: string | null; latencyMs: number | null }`; `spikeCookieSchema` → `{ present: boolean }`
- Root scripts: `lint`, `typecheck` (`npm run typecheck --workspaces --if-present`), `test` (`vitest run`), `build` (`npm run build --workspaces --if-present`), `e2e` (`playwright test`), `dev:mongo`, `dev:api`, `dev:web`

- [ ] **Step 1:** `git init`, then delete the template files listed above.
- [ ] **Step 2:** Create root configs.
  - Root `package.json`: `"private": true`, `"workspaces": ["packages/*","apps/*","infra"]`, `engines.node ">=22"`; devDeps `typescript@~6.0.3`, `eslint@^10.16`, `@eslint/js`, `typescript-eslint@^8.74`, `vitest@^5.1`, `prettier@^3.10`, `@types/node@^22`, `tsx@^4.23`, `globals`.
  - `eslint.config.js`: flat config with the import-boundary rules from Global Constraints, plus the React hooks plugin scoped to `apps/web`.
  - `vitest.config.ts`: `test.projects: ['packages/*','apps/*','infra']`.
  - CI workflow: `npm ci`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` on push/PR, Node 22.
- [ ] **Step 3: Write failing tests**

```ts
// i18n.test.ts
expect(isRtl('ar')).toBe(true); expect(isRtl('en')).toBe(false)
expect(ENABLED_LOCALES).toEqual(['en']); expect(DEFAULT_LOCALE).toBe('en')
// schemas.test.ts
expect(healthResponseSchema.parse({status:'ok',version:'1',time:'2026-11-28T00:00:00.000Z'}).status).toBe('ok')
expect(() => healthResponseSchema.parse({status:'down',version:'1',time:'x'})).toThrow()
expect(spikePingSchema.parse({id:'a',sentAt:'2026-11-28T00:00:00.000Z',processedAt:null,latencyMs:null}).latencyMs).toBeNull()
expect(() => apiErrorSchema.parse({error:{code:'x',message:'y'}})).toThrow()   // requestId required
```
- [ ] **Step 4:** Run `npm install && npx vitest run --project shared`. Expected: FAIL (modules missing).
- [ ] **Step 5:** Implement `packages/shared/src/*` per Interfaces (Zod 4, `z.iso.datetime()`).
- [ ] **Step 6:** Run `npm run lint && npm run typecheck && npm test`. Expected: all pass.
- [ ] **Step 7:** Commit `chore: replace vite template with npm workspaces monorepo`.

---

### Task 2: core — env, logger, errors

**Files:**
- Create: `packages/core/{package.json,tsconfig.json,vitest.config.ts}`, `packages/core/src/{env.ts,log.ts,errors.ts}`
- Test: `packages/core/src/{env.test.ts,log.test.ts,errors.test.ts}`

**Interfaces:**
- Produces:
  - `envSchema` (Zod) with keys:
    - `NODE_ENV` (`development|test|production`, default `development`)
    - `STAGE` (`local|dev|prod`, default `local`)
    - `APP_VERSION` (default `0.0.0-dev`)
    - `APP_ORIGIN` (url), `API_ORIGIN` (url)
    - `COOKIE_DOMAIN?` (must start with `.`)
    - `MONGODB_URI` (starts `mongodb://` or `mongodb+srv://`), `MONGODB_DB` (default `autodm`)
    - `LOG_LEVEL` (`fatal|error|warn|info|debug|trace`, default `info`)
    - `QUEUE_DRIVER` (`inline|sqs`, default `inline`)
    - `SQS_QUEUE_URL?` (url; **required when `QUEUE_DRIVER=sqs`**)
    - `ORIGIN_VERIFY_SECRET?` (min 32 chars; **required when `STAGE` ≠ `local`**)
    - `ENABLE_SPIKE_ROUTES` (`"true"|"false"` → boolean, default false)
  - `type Env`; `loadEnv(source: Record<string, string | undefined>): Env`.
  - `class EnvError extends Error`, whose message is `Invalid environment: KEY (reason), KEY (reason)`.
  - `createLogger(opts: { level: Env['LOG_LEVEL']; bindings?: Record<string, unknown>; destination?: pino.DestinationStream }): Logger`; `type Logger = pino.Logger`; `REDACT_PATHS: string[]` (authorization/cookie headers, `x-origin-verify`, `*.password`, `*.token`, `*.accessToken`, `*.refreshToken`, `*.secret`, `MONGODB_URI`), censor `[redacted]`.
  - `class AppError extends Error { code: string; httpStatus: number; expose: boolean; details?: unknown }`.
  - Subclasses: `NotFoundError` (`not_found`, 404), `UnauthorizedError` (`unauthorized`, 401), `ForbiddenError` (`forbidden`, 403), `ValidationError` (`validation_failed`, 400, `details`), `TenantViolationError` (`tenant_violation`, 500, `expose:false`), `NonRetryableJobError` (`non_retryable_job`, 500, `expose:false`).
  - `isAppError(e: unknown): e is AppError`.

- [ ] **Step 1: Write failing tests**

```ts
// env.test.ts
const base = { APP_ORIGIN:'http://localhost:5173', API_ORIGIN:'http://localhost:8787', MONGODB_URI:'mongodb://127.0.0.1:27017' }
expect(loadEnv(base).QUEUE_DRIVER).toBe('inline'); expect(loadEnv(base).ENABLE_SPIKE_ROUTES).toBe(false)
expect(() => loadEnv({ ...base, QUEUE_DRIVER:'sqs' })).toThrow(/SQS_QUEUE_URL/)
expect(() => loadEnv({ ...base, STAGE:'dev' })).toThrow(/ORIGIN_VERIFY_SECRET/)
expect(() => loadEnv({ ...base, COOKIE_DOMAIN:'example.com' })).toThrow(/COOKIE_DOMAIN/)
test('EnvError lists names but never values', () => {
  const bad = { ...base, MONGODB_URI:'postgres://user:hunter2@x' }
  expect(() => loadEnv(bad)).toThrow(EnvError)
  try { loadEnv(bad) } catch (e) { expect(String(e)).toContain('MONGODB_URI'); expect(String(e)).not.toContain('hunter2') }
})
// log.test.ts — capture output via a Writable destination
logger.info({ user: { password: 'p@ss' }, req: { headers: { authorization: 'Bearer abc' } } }, 'x')
expect(out).toContain('[redacted]'); expect(out).not.toContain('p@ss'); expect(out).not.toContain('Bearer abc')
// errors.test.ts
expect(new NotFoundError('nope')).toMatchObject({ code:'not_found', httpStatus:404, expose:true })
expect(new TenantViolationError('x').expose).toBe(false); expect(isAppError(new Error())).toBe(false)
```
- [ ] **Step 2:** Run `npx vitest run --project core`. Expected: FAIL.
- [ ] **Step 3:** Implement `env.ts`, `log.ts`, `errors.ts`. Use Zod `superRefine` for the conditional requirements. Build the error message from issue paths and messages only.
- [ ] **Step 4:** Run `npx vitest run --project core`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(core): validated env, redacting logger, typed app errors`.

---

### Task 3: core — Mongo client, tenant scoping, system collections, index registry

**Files:**
- Create: `packages/core/src/db/{client.ts,tenant.ts,system.ts,indexes.ts,ensure-indexes.cli.ts}`, `packages/core/src/testing/{mongo-global-setup.ts,mongo.ts}`
- Modify: `packages/core/vitest.config.ts` (add `globalSetup`), `packages/core/package.json` (script `db:indexes`, deps `mongodb@^7.9`, dev `mongodb-memory-server@^11.4`)
- Test: `packages/core/src/db/{tenant.test.ts,system.test.ts,indexes.test.ts}`

**Interfaces:**
- Consumes: `Env`, `TenantViolationError` (Task 2).
- Produces:
  - `getMongoClient(uri: string): Promise<MongoClient>`: cached per URI in module scope, `maxPoolSize: 3`.
  - `getDb(env: Pick<Env,'MONGODB_URI'|'MONGODB_DB'>): Promise<Db>`; `closeMongo(): Promise<void>`.
  - `type TenantDoc = { _id: ObjectId; orgId: ObjectId }`.
  - `forOrg(db: Db, orgId: ObjectId): TenantScope`, with `TenantScope.collection<T extends TenantDoc>(name: string): TenantCollection<T>`. `TenantCollection<T>` has:
    - `find(filter, options?)`, `findOne(filter, options?)`, `countDocuments(filter)`
    - `insertOne(doc: OptionalId<Omit<T,'orgId'>>): Promise<ObjectId>`, `insertMany(docs): Promise<ObjectId[]>`
    - `updateOne(filter, update, options?)`, `updateMany(filter, update, options?)`
    - `deleteOne(filter)`, `deleteMany(filter)`
    - `aggregate<R extends Document>(pipeline: Document[]): AggregationCursor<R>`
  - `SYSTEM_COLLECTIONS = ['spike_pings'] as const`; `systemCollection<T extends Document>(db: Db, name: (typeof SYSTEM_COLLECTIONS)[number]): Collection<T>`.
  - `interface IndexSpec { collection: string; key: Record<string, 1 | -1 | 'text'>; options?: CreateIndexesOptions & { name: string }; tenant: boolean }`.
  - `INDEXES: IndexSpec[]`, initially `[{ collection:'spike_pings', key:{ createdAt:1 }, options:{ name:'ttl_createdAt', expireAfterSeconds:86400 }, tenant:false }]`.
  - `assertTenantIndexes(specs: IndexSpec[]): void`; `ensureIndexes(db: Db, specs?: IndexSpec[]): Promise<string[]>`.
  - Testing: `getTestDb(): Promise<Db>` (unique DB name per call against the global replica set, from `process.env.TEST_MONGODB_URI`).

Guard rules for `TenantCollection`. Each violation throws `TenantViolationError`:
- A filter containing the key `orgId` at any depth (including inside `$and`/`$or`/`$nor` arrays and nested objects).
- An update whose operator object touches `orgId` (any `$` operator), or an update with no `$` operators.
- Insert docs containing `orgId`.
- Pipelines containing `$lookup`, `$graphLookup`, `$unionWith`, `$out` or `$merge`.
- `orgId` is injected as `{ orgId, ...filter }`, set on inserts, and prepended as `{ $match: { orgId } }` on pipelines.

- [ ] **Step 1: Write failing tests**

```ts
// tenant.test.ts (orgA, orgB = new ObjectId())
const a = forOrg(db, orgA).collection<Note>('notes'); const b = forOrg(db, orgB).collection<Note>('notes')
const id = await a.insertOne({ text: 'hello' })
expect(await b.findOne({ _id: id })).toBeNull()
expect((await b.updateOne({ _id: id }, { $set: { text: 'x' } })).matchedCount).toBe(0)
expect((await b.deleteMany({})).deletedCount).toBe(0)
expect((await a.findOne({ _id: id }))?.orgId.equals(orgA)).toBe(true)
expect(await b.aggregate([{ $match: {} }]).toArray()).toEqual([])
expect(() => a.find({ $or: [{ orgId: orgB }] })).toThrow(TenantViolationError)
await expect(a.updateOne({ _id: id }, { $set: { orgId: orgB } })).rejects.toThrow(TenantViolationError)
await expect(a.insertOne({ text: 'x', orgId: orgB } as never)).rejects.toThrow(TenantViolationError)
expect(() => a.aggregate([{ $lookup: { from: 'notes', localField: 'x', foreignField: 'y', as: 'z' } }])).toThrow(TenantViolationError)
// system.test.ts
expect(() => systemCollection(db, 'notes' as never)).toThrow()
// indexes.test.ts
expect(() => assertTenantIndexes([{ collection:'c', key:{ createdAt:1 }, options:{ name:'i' }, tenant:true }])).toThrow(/c.*i/)
expect(await ensureIndexes(db)).toContain('ttl_createdAt')
expect(await ensureIndexes(db)).toContain('ttl_createdAt')   // idempotent second run
```
- [ ] **Step 2:** Run `npx vitest run --project core`. Expected: FAIL (the first run downloads the mongod binary).
- [ ] **Step 3:** Implement `mongo-global-setup.ts`: start a `MongoMemoryReplSet` (1 member), export the URI via `process.env.TEST_MONGODB_URI`, stop it on teardown. Also implement `mongo.ts`.
- [ ] **Step 4:** Implement `client.ts`, `tenant.ts` (recursive key walk for the guards), `system.ts`, `indexes.ts`, and `ensure-indexes.cli.ts` (`loadEnv(process.env)` → `ensureIndexes` → log names → `closeMongo`).
- [ ] **Step 5:** Run `npx vitest run --project core`. Expected: PASS.
- [ ] **Step 6:** Commit `feat(core): mongo client, enforced tenant scoping, index registry`.

---

### Task 4: core — queue abstraction, backoff, SQS adapter, spike ping service

**Files:**
- Create: `packages/core/src/queue/{types.ts,backoff.ts,inline.ts,sqs.ts}`, `packages/core/src/spike/ping.ts`
- Modify: `packages/core/package.json` (dep `@aws-sdk/client-sqs@^3`)
- Test: `packages/core/src/queue/{types.test.ts,backoff.test.ts,inline.test.ts,sqs.test.ts}`, `packages/core/src/spike/ping.test.ts`

**Interfaces:**
- Consumes: `Logger`, `NonRetryableJobError`, `systemCollection`, `getTestDb`.
- Produces:
  - `interface QueueJob { type: string; payload: unknown; orgId?: string }`; `parseQueueJob(raw: unknown): QueueJob` (Zod; throws `NonRetryableJobError` on bad shape).
  - `interface EnqueueOptions { delaySec?: number }`; `MAX_DELAY_SEC = 900`.
  - `interface JobQueue { enqueue(job: QueueJob, opts?: EnqueueOptions): Promise<void>; enqueueBatch(jobs: QueueJob[]): Promise<void> }`.
  - `interface JobContext { logger: Logger; attempt: number }`; `type JobHandler = (job: QueueJob, ctx: JobContext) => Promise<void>`; `type JobHandlers = Record<string, JobHandler>`.
  - `dispatchJob(job: QueueJob, handlers: JobHandlers, ctx: JobContext): Promise<void>`: unknown type → `NonRetryableJobError`.
  - `computeBackoffSec(attempt: number, opts?: { baseSec?: number; capSec?: number }, random?: () => number): number` = `max(1, ceil(random() * min(capSec, baseSec * 2^(attempt-1))))`, defaults 10/900.
  - `class InlineQueue implements JobQueue`: `constructor(getHandlers: () => JobHandlers, opts: { logger: Logger })`, plus `drain(): Promise<void>`. Runs jobs asynchronously (`setTimeout(delaySec*1000)`), with `attempt: 1`. Handler errors are logged, not thrown.
  - `class SqsQueue implements JobQueue`: `constructor(opts: { client: { send(cmd: SendMessageCommand | SendMessageBatchCommand): Promise<unknown> }; queueUrl: string })`. The body is `JSON.stringify(job)`; batches are chunked by 10; a non-empty `Failed` throws.
  - Both queues throw `RangeError` when `delaySec` < 0 or > 900.
  - `createSpikePing(db: Db, queue: JobQueue, now?: Date): Promise<{ id: string }>`: inserts `{ _id, sentAt, processedAt: null, createdAt }` into `spike_pings`, then enqueues `{ type: 'spike.ping', payload: { id } }`.
  - `handleSpikePing(db: Db, payload: unknown, now?: Date): Promise<void>`: sets `processedAt` only if it is null (idempotent).
  - `getSpikePing(db: Db, id: string): Promise<SpikePing | null>`, returning the `spikePingSchema` shape; invalid id → `null`.

- [ ] **Step 1: Write failing tests**

```ts
expect(computeBackoffSec(1, {}, () => 1)).toBe(10); expect(computeBackoffSec(10, {}, () => 1)).toBe(900)
expect(computeBackoffSec(3, {}, () => 0)).toBe(1)
await expect(dispatchJob({ type:'nope', payload:{} }, {}, ctx)).rejects.toBeInstanceOf(NonRetryableJobError)
expect(() => parseQueueJob({ payload: 1 })).toThrow(NonRetryableJobError)
// inline: handler called once with job; drain resolves; throwing handler does not reject drain
// sqs: fake client records commands
await new SqsQueue({ client, queueUrl:'q' }).enqueue({ type:'t', payload:{a:1} }, { delaySec: 5 })
expect(sent[0].input).toEqual({ QueueUrl:'q', MessageBody:'{"type":"t","payload":{"a":1}}', DelaySeconds:5 })
await queue.enqueueBatch(Array.from({ length: 23 }, (_, i) => ({ type:'t', payload:i })))   // 3 batch commands: 10,10,3
await expect(queue.enqueue(job, { delaySec: 901 })).rejects.toBeInstanceOf(RangeError)
// ping.test.ts (InlineQueue wired to handleSpikePing)
const { id } = await createSpikePing(db, queue); await queue.drain()
const p = await getSpikePing(db, id); expect(p?.processedAt).not.toBeNull(); expect(p?.latencyMs).toBeGreaterThanOrEqual(0)
await handleSpikePing(db, { id }); expect((await getSpikePing(db, id))?.processedAt).toBe(p?.processedAt)   // idempotent
expect(await getSpikePing(db, 'not-an-id')).toBeNull()
```
- [ ] **Step 2:** Run `npx vitest run --project core`. Expected: FAIL.
- [ ] **Step 3:** Implement the files per Interfaces.
- [ ] **Step 4:** Run `npx vitest run --project core`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(core): job queue abstraction with inline and sqs drivers`.

---

### Task 5: api — Hono app, middleware, routes, local dev server

**Files:**
- Create: `apps/api/{package.json,tsconfig.json,vitest.config.ts}`, `apps/api/src/http/app.ts`, `apps/api/src/http/middleware/{request-id,origin-verify,cors,app-origin,errors}.ts`, `apps/api/src/http/routes/{health,spike}.ts`, `apps/api/src/jobs.ts`, `apps/api/src/local.ts`, `apps/api/scripts/dev-mongo.ts`, root `.env.example`
- Test: `apps/api/src/http/app.test.ts`

**Interfaces:**
- Consumes: `Env`, `loadEnv`, `createLogger`, `AppError`/`isAppError`, `getDb`, `JobQueue`, `InlineQueue`, `JobHandlers`, spike functions, shared schemas.
- Produces:
  - `interface AppDeps { env: Env; logger: Logger; getDb: () => Promise<Db>; queue: JobQueue }`.
  - `createApp(deps: AppDeps): Hono<AppEnv>`, where `type AppEnv = { Variables: { requestId: string; logger: Logger } }`.
  - `buildJobHandlers(deps: { getDb: () => Promise<Db> }): JobHandlers` with `{ 'spike.ping': ... }`.
- Middleware order:
  1. `requestId`: `crypto.randomUUID()`, sets response header `x-request-id`.
  2. `originVerify(secret?)`: no-op if undefined; otherwise `crypto.timingSafeEqual` on the `x-origin-verify` header → 403.
  3. Hono `secureHeaders()`.
  4. `cors({ origin: (o) => (o === env.APP_ORIGIN ? o : null), credentials: true, allowMethods: ['GET','POST','PATCH','DELETE','OPTIONS'], allowHeaders: ['content-type'], maxAge: 600 })`. Use the function form: Hono's string form echoes the configured origin to every caller.
  5. `requireAppOrigin(env.APP_ORIGIN)`: on POST/PATCH/DELETE under `/v1`, `Origin` must equal `APP_ORIGIN` → else 403.
  6. Routes.
  7. `onError`: AppError → `{ error: { code, message: expose ? message : 'Something went wrong', requestId } }` with its status; other errors → 500 `internal_error` + log. `notFound` → 404 `not_found`.
- Routes:
  - `GET /v1/health` → `HealthResponse`.
  - Only if `ENABLE_SPIKE_ROUTES`:
    - `POST /v1/spike/cookie` → 204 + `Set-Cookie: autodm_spike=1; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=600` plus `; Domain=<COOKIE_DOMAIN>` when set.
    - `GET /v1/spike/cookie` → `{ present }`.
    - `POST /v1/spike/pings` → 201 `{ id }`.
    - `GET /v1/spike/pings/:id` → 200 `SpikePing` | 404.
- Scripts: `dev:mongo` (persistent `MongoMemoryReplSet`, dbPath `.data/mongo`, port 27017, wiredTiger); `dev:api` (`node --env-file-if-exists=.env.local --import tsx src/local.ts`, port 8787, InlineQueue).

- [ ] **Step 1: Write failing tests** (`app.request(...)` with fake deps: test logger, `getTestDb`, InlineQueue)

```ts
const res = await app.request('/v1/health'); expect(res.status).toBe(200)
expect(healthResponseSchema.parse(await res.json()).version).toBe(env.APP_VERSION); expect(res.headers.get('x-request-id')).toBeTruthy()
const pre = await app.request('/v1/health', { method:'OPTIONS', headers:{ Origin: env.APP_ORIGIN, 'Access-Control-Request-Method':'POST' } })
expect(pre.headers.get('access-control-allow-origin')).toBe(env.APP_ORIGIN); expect(pre.headers.get('access-control-allow-credentials')).toBe('true')
const evil = await app.request('/v1/health', { headers:{ Origin:'https://evil.test' } }); expect(evil.headers.get('access-control-allow-origin')).toBeNull()
expect((await app.request('/v1/spike/pings', { method:'POST' })).status).toBe(403)                                   // no Origin
expect((await app.request('/v1/spike/pings', { method:'POST', headers:{ Origin:'https://evil.test' } })).status).toBe(403)
// origin verify (app built with ORIGIN_VERIFY_SECRET = 'x'.repeat(32))
expect((await app2.request('/v1/health')).status).toBe(403)
expect((await app2.request('/v1/health', { headers:{ 'x-origin-verify':'y'.repeat(32) } })).status).toBe(403)
expect((await app2.request('/v1/health', { headers:{ 'x-origin-verify':'x'.repeat(32) } })).status).toBe(200)
// spike cookie (COOKIE_DOMAIN '.example.test')
const set = await app.request('/v1/spike/cookie', { method:'POST', headers:{ Origin: env.APP_ORIGIN } })
expect(set.headers.get('set-cookie')).toMatch(/autodm_spike=1;.*Domain=\.example\.test.*HttpOnly.*Secure.*SameSite=Lax/i)
// spike ping round-trip: POST → queue.drain() → GET shows processedAt
// spike routes absent when ENABLE_SPIKE_ROUTES=false → 404 apiErrorSchema body
// thrown plain Error in a test route → 500 body.error.code 'internal_error', body has no 'stack'
```
- [ ] **Step 2:** Run `npx vitest run --project api`. Expected: FAIL.
- [ ] **Step 3:** Implement middleware, routes, `createApp`, `jobs.ts`, `local.ts`, `dev-mongo.ts`, and `.env.example` (every `envSchema` key, with local defaults).
- [ ] **Step 4:** Run `npx vitest run --project api`. Expected: PASS.
- [ ] **Step 5:** Manual check: `npm run dev:mongo` and `npm run dev:api` in two shells, then `curl -s localhost:8787/v1/health`. Expected: `{"status":"ok",...}`.
- [ ] **Step 6:** Commit `feat(api): hono app with health, spike routes and security middleware`.

---

### Task 6: api — Lambda handlers and SSM bootstrap

**Files:**
- Create: `apps/api/src/bootstrap.ts`, `apps/api/src/handlers/{api.ts,worker.ts}`
- Modify: `apps/api/package.json` (deps `@aws-sdk/client-ssm@^3`, `@aws-sdk/client-sqs@^3`, dev `@types/aws-lambda`)
- Test: `apps/api/src/{bootstrap.test.ts,handlers/worker.test.ts,handlers/api.test.ts}`

**Interfaces:**
- Consumes: `createApp`, `buildJobHandlers`, `loadEnv`, `SqsQueue`, `parseQueueJob`, `dispatchJob`, `NonRetryableJobError`, `createLogger`, `getDb`.
- Produces:
  - `loadLambdaEnv(opts: { base: Record<string,string|undefined>; prefix?: string; ssm: { send(cmd: GetParametersByPathCommand): Promise<GetParametersByPathCommandOutput> } }): Promise<Env>`. It pages through `NextToken`, uses `WithDecryption: true`, and maps the key from the last path segment. SSM values override base.
  - `processSqsBatch(records: SQSRecord[], handlers: JobHandlers, logger: Logger): Promise<SQSBatchResponse>`. `attempt = Number(record.attributes.ApproximateReceiveCount)`. `NonRetryableJobError` → logged + acked. Any other error → `batchItemFailures` entry `{ itemIdentifier: messageId }`.
  - `handlers/api.ts`:
    - `createHttpHandler(getApp: () => Promise<Hono<AppEnv>>): (event: LambdaFunctionURLEvent, context: Context) => Promise<APIGatewayProxyResult>` (uses `hono/aws-lambda` `handle`).
    - `export const handler = createHttpHandler(memoizedGetApp)`, where `memoizedGetApp` builds env via `loadLambdaEnv({ base: process.env, prefix: process.env.SSM_PARAMETER_PREFIX, ssm: new SSMClient({}) })`, then `SqsQueue` + `createApp`.
  - `handlers/worker.ts`:
    - `createWorkerHandler(getDeps: () => Promise<{ handlers: JobHandlers; logger: Logger }>): SQSHandler` → `processSqsBatch`.
    - `export const handler = createWorkerHandler(memoizedDeps)`.

- [ ] **Step 1: Write failing tests**

```ts
// bootstrap.test.ts — fake ssm returns 2 pages
expect((await loadLambdaEnv({ base: { APP_ORIGIN:'https://app.x.test', API_ORIGIN:'https://api.x.test' }, prefix:'/autodm/dev/', ssm })).MONGODB_URI).toBe('mongodb+srv://from-ssm')
expect(calls.map(c => c.input.NextToken)).toEqual([undefined, 'p2'])
// worker.test.ts
const r = await processSqsBatch([rec('1', ok), rec('2', failing), rec('3', 'not json'), rec('4', unknownType)], handlers, logger)
expect(r.batchItemFailures).toEqual([{ itemIdentifier: '2' }])
expect(okHandler).toHaveBeenCalledWith(expect.objectContaining({ type:'ok' }), expect.objectContaining({ attempt: 3 }))  // ApproximateReceiveCount '3'
// api.test.ts — createHttpHandler(async () => createApp(fakeDeps)) with a Function URL (payload v2) event fixture
// GET /v1/health + x-origin-verify → statusCode 200; without the header → 403
```
- [ ] **Step 2:** Run `npx vitest run --project api`. Expected: FAIL.
- [ ] **Step 3:** Implement `bootstrap.ts`, `worker.ts`, `api.ts`.
- [ ] **Step 4:** Run `npx vitest run --project api`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(api): lambda handlers for http and sqs worker with ssm config`.

---

### Task 7: web — Vite SPA scaffold, design system, theme, i18n, API client

**Files:**
- Create: `apps/web/{package.json,tsconfig.json,vite.config.ts,vitest.config.ts,index.html,components.json}`, `apps/web/public/favicon.svg`, `apps/web/src/{main.tsx,router.tsx}`, `apps/web/src/routes/{__root.tsx,index.tsx}`, `apps/web/src/styles/app.css`, `apps/web/src/theme/{theme.ts,ThemeProvider.tsx,ThemeToggle.tsx,no-flash.ts}`, `apps/web/src/i18n/{index.ts,locales/en.json}`, `apps/web/src/lib/{api.ts,cn.ts}`, `apps/web/src/components/ui/{button,card,badge,skeleton,separator,dropdown-menu}.tsx`
- Test: `apps/web/src/{theme/theme.test.ts,i18n/i18n.test.ts,lib/api.test.ts,logical-properties.test.ts,routes/index.test.tsx}`

**Interfaces:**
- Consumes: `@autodm/shared` (`Locale`, `isRtl`, `DEFAULT_LOCALE`, `apiErrorSchema`).
- Produces:
  - Theme:
    - `type ThemePreference = 'light'|'dark'|'system'`; `THEME_STORAGE_KEY = 'autodm-theme'`.
    - `resolveTheme(pref: ThemePreference, systemDark: boolean): 'light'|'dark'`.
    - `readStoredPreference(storage: Pick<Storage,'getItem'> | undefined): ThemePreference`: try/catch → `'system'`.
    - `applyTheme(root: HTMLElement, theme: 'light'|'dark'): void` toggles the `dark` class and sets `style.colorScheme`.
    - `NO_FLASH_SCRIPT: string`: an inline script with the same logic, for `<head>`.
  - `<ThemeProvider>` + `useTheme(): { preference; resolved; setPreference }`; `<ThemeToggle>` (dropdown: Light/Dark/System, labels from i18n).
  - i18n: `initI18n(locale?: Locale): i18n`; `setDocumentLocale(root: HTMLElement, locale: Locale): void` sets `lang` + `dir`.
  - API client:
    - `API_BASE_URL = import.meta.env.VITE_API_URL`.
    - `class ApiError extends Error { status: number; code: string; requestId?: string }`.
    - `apiFetch<S extends z.ZodType>(path: string, schema: S, init?: RequestInit): Promise<z.infer<S>>`: always `credentials: 'include'`; adds `content-type: application/json` when there is a body; 204 → `undefined`; non-2xx → `ApiError` parsed from `apiErrorSchema` (fallback code `network_error`/`unknown_error`).
  - `cn(...classes)` (clsx + tailwind-merge).
  - Router: TanStack Router file routes via `@tanstack/router-plugin/vite` (`autoCodeSplitting: true`); `QueryClient` in router context; root route renders `<Outlet/>` with a 404 component using i18n.
- Design tokens (`app.css`):
  - Tailwind v4 `@import "tailwindcss"`; `@custom-variant dark (&:where(.dark, .dark *))`.
  - `@theme` tokens: `background, foreground, card, card-foreground, muted, muted-foreground, border, input, ring, primary, primary-foreground, accent, accent-foreground, destructive, success, warning`, in oklch with light + `.dark` values.
  - `--radius: 0.75rem`; font `Inter Variable` via `@fontsource-variable/inter`.
  - Linear/Stripe-like neutral base with one brand hue; exact palette is the implementer's call. Use the `frontend-design` skill.
- shadcn components: generated with the shadcn CLI or written by hand to shadcn's source. They must use logical utilities only (`ms-/me-/ps-/pe-/start-/end-`, `text-start/end`).

- [ ] **Step 1: Write failing tests**

```ts
expect(resolveTheme('system', true)).toBe('dark'); expect(resolveTheme('light', true)).toBe('light')
expect(readStoredPreference({ getItem: () => { throw new Error('blocked') } })).toBe('system')
expect(readStoredPreference({ getItem: () => 'bogus' })).toBe('system')
applyTheme(document.documentElement, 'dark'); expect(document.documentElement.classList.contains('dark')).toBe(true)
setDocumentLocale(document.documentElement, 'ar'); expect(document.documentElement.dir).toBe('rtl'); expect(document.documentElement.lang).toBe('ar')
// api.test.ts (fetch mocked)
await apiFetch('/v1/health', healthResponseSchema); expect(fetchMock).toHaveBeenCalledWith(`${base}/v1/health`, expect.objectContaining({ credentials: 'include' }))
fetchMock.mockResolvedValueOnce(json(403, { error: { code:'forbidden', message:'No', requestId:'r1' } }))
await expect(apiFetch('/x', z.unknown())).rejects.toMatchObject({ status: 403, code: 'forbidden', requestId: 'r1' })
// logical-properties.test.ts — glob apps/web/src/**/*.{ts,tsx,css}; regex /(^|[\s"'`:])(-?(ml|mr|pl|pr|left|right)-|text-(left|right)\b|border-[lr]\b|rounded-[lr]\b|float-(left|right))/ → no matches
// routes/index.test.tsx — render router at '/', expect heading text === en.json landing.title
```
- [ ] **Step 2:** Run `npx vitest run --project web`. Expected: FAIL.
- [ ] **Step 3:** Scaffold `apps/web`.
  - Deps: `react@^19.3`, `react-dom`, `@tanstack/react-router@^1.170`, `@tanstack/react-query@^5.108`, `i18next@^27`, `react-i18next@^18`, `radix-ui`, `class-variance-authority`, `clsx`, `tailwind-merge`, `lucide-react`, `@fontsource-variable/inter`, `zod`, `@autodm/shared`.
  - Dev deps: `vite@^8.4`, `@vitejs/plugin-react`, `@tanstack/router-plugin`, `@tailwindcss/vite`, `tailwindcss@^4.3`, `jsdom`, `@testing-library/react`, `@testing-library/jest-dom`.
  - `index.html` puts `NO_FLASH_SCRIPT` inline in `<head>`.
- [ ] **Step 4:** Implement theme, i18n, `apiFetch`, tokens, UI primitives, and the `__root`/`index` routes (the index shows `landing.title`).
- [ ] **Step 5:** Run `npx vitest run --project web && npm run typecheck -w @autodm/web && npm run build -w @autodm/web`. Expected: PASS, build emits `dist/`.
- [ ] **Step 6:** Commit `feat(web): vite spa with design tokens, theming, i18n and api client`.

---

### Task 8: web — landing page, dev pages, static prerender, Hostinger `.htaccess`, e2e smoke

**Files:**
- Create: `apps/web/src/marketing/{paths.ts,render.tsx,pages/LandingPage.tsx}`, `apps/web/src/routes/spike.tsx`, `apps/web/src/routes/dev/design.tsx`, `apps/web/scripts/prerender.ts`, `apps/web/htaccess.template`, root `playwright.config.ts`, `tests/e2e/smoke.spec.ts`
- Modify: `apps/web/src/routes/index.tsx` (render `LandingPage`), `apps/web/vite.config.ts` (`spaFallback` plugin, `build.manifest: true`), `apps/web/package.json` (`build` = `vite build && vite build --ssr src/marketing/render.tsx --outDir dist-ssr && tsx scripts/prerender.ts`), `apps/web/src/i18n/locales/en.json`
- Test: `apps/web/scripts/prerender.test.ts`, `tests/e2e/smoke.spec.ts`

**Interfaces:**
- Consumes: Task 7 theme/i18n/ui/apiFetch, shared spike schemas.
- Produces:
  - `MARKETING_PATHS = ['/'] as const`; `type MarketingPath` (Phase 2 adds `/pricing`, `/privacy`, `/terms`, `/data-deletion`).
  - `renderMarketingPage(path: MarketingPath): { html: string; title: string; description: string }`: `renderToString` of the page with i18n `en`, no router.
  - `prerender(opts: { distDir: string; ssrEntry: string; apiOrigin: string }): Promise<void>`. It:
    1. renames `dist/index.html` → `dist/app.html`;
    2. writes each marketing path to `dist/<path>/index.html` (`/` → `dist/index.html`) with `<title>`, meta description, the built CSS `<link>` from the Vite manifest, `NO_FLASH_SCRIPT` inline, and no JS bundle;
    3. writes `dist/.htaccess` from `htaccess.template`, replacing `__API_ORIGIN__` and `__NO_FLASH_SHA256__` (base64 SHA-256 of `NO_FLASH_SCRIPT`).
  - `.htaccess` must contain:
    - `RewriteEngine On`.
    - A file-or-directory passthrough (`-f`/`-d` → `[L]`), then the fallback `RewriteRule ^ /app.html [L]`.
    - `Cache-Control: no-cache` for `index.html`/`app.html`; `public, max-age=31536000, immutable` under `/assets/`.
    - Headers: `Strict-Transport-Security: max-age=31536000; includeSubDomains`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`, and `Content-Security-Policy: default-src 'self'; script-src 'self' 'sha256-__NO_FLASH_SHA256__'; connect-src 'self' __API_ORIGIN__; img-src 'self' data: https:; style-src 'self' 'unsafe-inline'; font-src 'self'; frame-ancestors 'none'; base-uri 'self'`.
  - `spaFallback()` Vite plugin: in dev and preview, a GET for a path that has no file extension, isn't a marketing path and isn't `/@`/`/assets` gets `app.html` in preview and `index.html` in dev.
  - `/dev/design`: style guide of tokens + components. `beforeLoad` throws `notFound()` unless `import.meta.env.DEV`.
  - `/spike`: `beforeLoad` → `notFound()` unless `import.meta.env.VITE_ENABLE_SPIKE === 'true'`. Four buttons:
    1. API health
    2. Set cookie (POST)
    3. Read cookie (GET → `present`)
    4. Queue ping (POST, then poll GET every 250 ms up to 10 s; shows `latencyMs`)

    Each shows its result or error code.
- Landing copy (en.json `landing.*`): product name, a one-line value proposition, three benefit points (instant comment replies, AI that writes in your voice, follow-gated content), and the text "Opening soon". No sign-up button until Phase 2 (no dead buttons).

- [ ] **Step 1: Write failing tests**

```ts
// prerender.test.ts — run prerender() against a fixture dist (index.html + .vite/manifest.json + assets/app-abc.css)
expect(await exists('dist/app.html')).toBe(true)
const home = await read('dist/index.html'); expect(home).toContain('<h1'); expect(home).toContain('assets/app-abc.css'); expect(home).not.toMatch(/<script[^>]+src=/)
const ht = await read('dist/.htaccess'); expect(ht).toContain('RewriteRule ^ /app.html [L]'); expect(ht).toContain('connect-src \'self\' https://api.example.test')
expect(ht).toContain(`'sha256-${sha256b64(NO_FLASH_SCRIPT)}'`); expect(ht).not.toContain('__')
// smoke.spec.ts (webServer: build with VITE_API_URL=http://localhost:8787, then `vite preview --port 4173`)
test('landing renders without JavaScript', ...)       // context javaScriptEnabled:false → h1 visible with landing.title
test('dark preference applies before paint', ...)     // colorScheme:'dark' → html has class 'dark' on DOMContentLoaded
test('deep SPA link falls back to app shell', ...)    // goto('/w/demo/automations') → 404 component text (SPA), not landing h1
test('no console errors on landing', ...)
```
- [ ] **Step 2:** Run `npx vitest run --project web`. Expected: FAIL.
- [ ] **Step 3:** Implement `LandingPage` (use the `frontend-design` skill; responsive at 360 px; light/dark), `render.tsx`, `paths.ts`, `prerender.ts`, `htaccess.template`, `spaFallback`, `/dev/design`, `/spike`.
- [ ] **Step 4:** Run `npx vitest run --project web && npm run build -w @autodm/web && npx playwright install chromium && npm run e2e`. Expected: PASS; `apps/web/dist` contains `index.html`, `app.html`, `.htaccess`, `assets/`.
- [ ] **Step 5:** Commit `feat(web): prerendered landing, spike and design pages, hostinger htaccess`.

---

### Task 9: infra — CDK stack for API, worker, SQS + DLQ, CloudFront

**Files:**
- Create: `infra/{package.json,tsconfig.json,vitest.config.ts,cdk.json}`, `infra/bin/autodm.ts`, `infra/lib/api-stack.ts`
- Test: `infra/test/api-stack.test.ts`

**Interfaces:**
- Consumes: entry files `apps/api/src/handlers/api.ts` and `apps/api/src/handlers/worker.ts` (exported `handler`).
- Produces:
  - `interface ApiStackProps extends StackProps { stage: 'dev'|'prod'; appOrigin: string; apiOrigin: string; cookieDomain?: string; originVerifySecret: string; domainName?: string; certificateArn?: string; enableSpikeRoutes: boolean }`.
  - `class ApiStack extends Stack`, exposing `queue`, `dlq`, `apiFunction`, `workerFunction`, `distribution`.
  - `bin/autodm.ts` reads `STAGE`, `APP_ORIGIN`, `API_ORIGIN`, `COOKIE_DOMAIN`, `ORIGIN_VERIFY_SECRET` (required, ≥ 32 chars), `API_DOMAIN_NAME`, `API_CERTIFICATE_ARN` (us-east-1) and `ENABLE_SPIKE_ROUTES` from `process.env`, then creates `AutoDm-<stage>-Api`.
- Resources:
  - **DLQ**: retention 14 days.
  - **Queue**: visibility 360 s, `deadLetterQueue: { queue: dlq, maxReceiveCount: 6 }`, SSE-SQS encryption.
  - **Lambdas** (`NodejsFunction`): `arm64`, newest Node runtime ≥ 22, ESM bundling (`format: ESM`, `target: node22`, `minify`, `sourceMap`, `externalModules: ['@aws-sdk/*']`, banner with a `createRequire` shim). Log groups have `ONE_MONTH` retention.
  - **API Lambda**: memory 512, timeout 29 s.
  - **Worker Lambda**: memory 1024, timeout 60 s, `SqsEventSource(queue, { batchSize: 10, maxConcurrency: 10, reportBatchItemFailures: true })`.
  - **Lambda env**: `STAGE`, `NODE_ENV=production`, `APP_ORIGIN`, `API_ORIGIN`, `COOKIE_DOMAIN`, `QUEUE_DRIVER=sqs`, `SQS_QUEUE_URL`, `ORIGIN_VERIFY_SECRET`, `ENABLE_SPIKE_ROUTES`, `SSM_PARAMETER_PREFIX=/autodm/<stage>/`.
  - **IAM**: both roles get `ssm:GetParametersByPath` on `arn:aws:ssm:<region>:<account>:parameter/autodm/<stage>/*` and `.../autodm/<stage>` (the path itself); the API role gets `sqs:SendMessage` on the queue.
  - **API Function URL**: `authType: NONE`, invoke mode `BUFFERED`.
  - **CloudFront**: origin `FunctionUrlOrigin(url, { customHeaders: { 'x-origin-verify': secret } })`; default behavior `ALLOW_ALL` methods, `CACHING_DISABLED`, `ALL_VIEWER_EXCEPT_HOST_HEADER`, `HTTPS_ONLY`, response headers policy `SECURITY_HEADERS`; `domainNames`/`certificate` only when both are provided.
  - **Outputs**: distribution domain, queue URL, DLQ URL.
  - **CloudWatch alarm**: DLQ `ApproximateNumberOfMessagesVisible > 0` (no SNS action yet; the email topic comes in Phase 3).

- [ ] **Step 1: Write failing tests** (`new App({ context: { 'aws:cdk:bundling-stacks': [] } })` to skip esbuild)

```ts
t.hasResourceProperties('AWS::SQS::Queue', { VisibilityTimeout: 360, RedrivePolicy: Match.objectLike({ maxReceiveCount: 6 }) })
t.hasResourceProperties('AWS::Lambda::EventSourceMapping', { BatchSize: 10, ScalingConfig: { MaximumConcurrency: 10 }, FunctionResponseTypes: ['ReportBatchItemFailures'] })
t.allResourcesProperties('AWS::Lambda::Function', { Architectures: ['arm64'] })   // excluding CDK custom-resource helpers if any
t.hasResourceProperties('AWS::Lambda::Url', { AuthType: 'NONE' })
t.hasResourceProperties('AWS::CloudFront::Distribution', { DistributionConfig: Match.objectLike({ Origins: Match.arrayWith([Match.objectLike({ OriginCustomHeaders: [{ HeaderName: 'x-origin-verify', HeaderValue: secret }] })]) }) })
t.hasResourceProperties('AWS::Logs::LogGroup', { RetentionInDays: 30 })
expect(JSON.stringify(t.toJSON())).not.toMatch(/AWS::EC2::(NatGateway|VPC)/)
// no domainName/cert props → Distribution has no Aliases
```
- [ ] **Step 2:** Run `npx vitest run --project infra`. Expected: FAIL.
- [ ] **Step 3:** Implement `api-stack.ts` + `bin/autodm.ts`. Deps: `aws-cdk-lib@^2.278`, `constructs@^10.8`, dev `aws-cdk@^2.1149`, `esbuild@^0.28` (local bundling; no Docker available). Scripts: `synth`, `deploy`.
- [ ] **Step 4:** Run `npx vitest run --project infra`, then `STAGE=dev APP_ORIGIN=https://app.example.test API_ORIGIN=https://api.example.test ORIGIN_VERIFY_SECRET=$(openssl rand -hex 24) npx cdk synth -a "npx tsx bin/autodm.ts"` in `infra/`. Expected: tests PASS; synth prints a template, and esbuild bundles both handlers without error.
- [ ] **Step 5:** Commit `feat(infra): cdk stack with sqs dlq, api and worker lambdas, cloudfront`.

---

### Task 10: Documentation set and README

**Files:**
- Create: `README.md`, `docs/{architecture.md,env.md,data-model.md,capability-matrix.md,api.md,deployment.md,meta-app-setup.md}`
- Test: `packages/core/src/env.docs.test.ts`

**Interfaces:**
- Consumes: `envSchema` keys (Task 2), routes (Task 5), stack props (Task 9), spec §6–§9, §15.

Content requirements:
- `README.md`: what AutoDM is (2 lines), repo map, prerequisites (Node 22+), quickstart (`npm install`, `cp .env.example .env.local`, `npm run dev:mongo`, `npm run dev:api`, `npm run dev:web`), test commands, links to `docs/`.
- `env.md`: one table row per `envSchema` key (name, required when, default, example, where set: `.env.local` / Lambda env / SSM), plus web `VITE_API_URL` and `VITE_ENABLE_SPIKE`, plus Lambda-only `SSM_PARAMETER_PREFIX`, plus the deploy-time `ORIGIN_VERIFY_SECRET`, `API_DOMAIN_NAME` and `API_CERTIFICATE_ARN`.
- `architecture.md`: spec §6 diagram + request paths, the queue model, and an "exit paths" note.
- `data-model.md`: tenancy rules (§8.1), the `forOrg` guard list, system collections, and the index registry rule. Phase 2+ collections are listed as "planned".
- `capability-matrix.md`: spec §9.2 table + legend + a "verify" column of official doc links to fill per provider phase.
- `api.md`: `/v1/health`, the spike endpoints, and the error format.
- `deployment.md`: the Hostinger upload (subdomain docroot, `.htaccess`), DNS records, ACM cert in us-east-1, SSM parameters to create (`/autodm/<stage>/MONGODB_URI`, `MONGODB_DB`), `cdk bootstrap` + `deploy`, the Atlas M0 region rule and network access trade-off, and a **Spike runbook** with a results table (cookie across subdomains ✅/❌, health via CloudFront ✅/❌, direct Function URL rejected ✅/❌, ping latency p50/max over 10 pings, cold start ms).
- `meta-app-setup.md`: the owner checklist from spec §15 (items 1–12) in plain language.

- [ ] **Step 1: Write failing test**

```ts
const doc = readFileSync(new URL('../../../docs/env.md', import.meta.url), 'utf8')
for (const key of Object.keys(envSchema.shape)) expect(doc).toContain(`\`${key}\``)
```
- [ ] **Step 2:** Run `npx vitest run --project core -t env.docs`. Expected: FAIL (file missing).
- [ ] **Step 3:** Write the docs.
- [ ] **Step 4:** Run `npm run lint && npm run typecheck && npm test && npm run build`. Expected: all PASS.
- [ ] **Step 5:** Commit `docs: architecture, env, data model, capability matrix, deployment runbook`.

---

### Task 11: Deploy spike (owner-gated)

**Blocked until the owner provides:**
- an AWS account with CLI credentials
- a domain with DNS access
- an ACM certificate for `api.<domain>` in us-east-1
- a Hostinger subdomain `app.<domain>`
- an Atlas M0 cluster URI stored in SSM

Do not fake results. If any of these are missing, stop after Task 10 and report Phase 1 as "complete except spike".

- [ ] **Step 1:** Follow `docs/deployment.md` → deploy the `dev` stack with `ENABLE_SPIKE_ROUTES=true`, `COOKIE_DOMAIN=.<domain>`.
- [ ] **Step 2:** Build the web with `VITE_API_URL=https://api.<domain> VITE_ENABLE_SPIKE=true` and upload `apps/web/dist` to the Hostinger subdomain docroot.
- [ ] **Step 3:** Open `https://app.<domain>/spike` and run all four checks. Then confirm that `curl -i <function-url>/v1/health` returns 403 and that a hard refresh on `https://app.<domain>/w/x/y` serves the SPA 404 page.
- [ ] **Step 4:** Record the numbers in the `docs/deployment.md` results table. Expected: cookie present ✅, health ✅, direct URL 403 ✅, ping latency p50 < 1500 ms.
- [ ] **Step 5:** Commit `docs: record phase 1 deploy spike results`.
