import { randomUUID } from 'node:crypto'
import { createAuth } from '@autodm/core/auth'
import type { Auth } from '@autodm/core/auth'
import { createDataAccess } from '@autodm/core/data'
import type { DataAccess } from '@autodm/core/data'
import { ensureIndexes, getMongoClient } from '@autodm/core/db'
import { loadEnv } from '@autodm/core/env'
import type { Env } from '@autodm/core/env'
import { createLogger } from '@autodm/core/log'
import { DevMailer, listDevMail } from '@autodm/core/mail'
import { InlineQueue } from '@autodm/core/queue'
import type { JobHandlers } from '@autodm/core/queue'
import type { Hono } from 'hono'
import { organizationHooks } from '../hooks.ts'
import { createApp } from '../http/app.ts'
import { buildJobHandlers } from '../jobs.ts'
import type { AppEnv } from '../http/types.ts'

export const APP_ORIGIN = 'https://app.example.test'
export const API_ORIGIN = 'https://api.example.test'

export interface RequestOptions {
  method?: string
  body?: unknown
  cookie?: string
  headers?: Record<string, string>
  redirect?: 'manual'
}

export interface Harness {
  app: Hono<AppEnv>
  env: Env
  data: DataAccess
  auth: Auth
  request(path: string, opts?: RequestOptions): Promise<Response>
  signUp(name: string, email: string, password?: string): Promise<Response>
  verifyLatest(email: string): Promise<{ response: Response; cookie: string }>
  signUpVerified(name: string, email: string): Promise<string>
  createWorkspace(cookie: string, name: string, timezone?: string): Promise<{ id: string; slug: string }>
  /** Waits for queued background jobs (event processing, post sync) to finish. */
  drain(): Promise<void>
}

/** Cookie header ("a=1; b=2") built from a response's Set-Cookie headers. */
export function cookieFrom(res: Response): string {
  return res.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .filter((c): c is string => Boolean(c) && !c!.endsWith('='))
    .join('; ')
}

export const PASSWORD = 'correct-horse-battery'

/** A full API (real Better Auth, real in-memory Mongo, dev mailer) for HTTP-level tests. */
export async function createHarness(overrides: Record<string, string> = {}): Promise<Harness> {
  const uri = process.env.TEST_MONGODB_URI
  if (!uri) throw new Error('TEST_MONGODB_URI not set')
  const env = loadEnv({
    APP_ORIGIN,
    API_ORIGIN,
    MONGODB_URI: uri,
    MONGODB_DB: `autodm_test_${randomUUID().slice(0, 8)}`,
    BETTER_AUTH_SECRET: 's'.repeat(40),
    TOKEN_ENCRYPTION_KEYS: `k1:${Buffer.alloc(32, 9).toString('base64')}`,
    ENABLE_MOCK_PROVIDER: 'true',
    ...overrides,
  })
  const logger = createLogger({ level: 'fatal' })
  const client = await getMongoClient(env.MONGODB_URI)
  const db = client.db(env.MONGODB_DB)
  await ensureIndexes(db)
  const data = await createDataAccess(async () => db)
  const mailer = new DevMailer({ data, logger })
  const auth = createAuth({ db, client, env, mailer, hooks: organizationHooks(data) })
  let handlers: JobHandlers = {}
  const queue = new InlineQueue(() => handlers, { logger })
  const app = createApp({ env, logger, data, queue, auth })
  handlers = buildJobHandlers({ data, env, queue })

  const request = async (path: string, opts: RequestOptions = {}): Promise<Response> => {
    const headers: Record<string, string> = { Origin: APP_ORIGIN, ...opts.headers }
    if (opts.cookie) headers.Cookie = opts.cookie
    let body: string | undefined
    if (opts.body !== undefined) {
      headers['content-type'] = 'application/json'
      body = JSON.stringify(opts.body)
    }
    return app.request(path.startsWith('http') ? path.replace(API_ORIGIN, '') : path, {
      method: opts.method ?? (body ? 'POST' : 'GET'),
      headers,
      ...(body !== undefined ? { body } : {}),
      ...(opts.redirect ? { redirect: opts.redirect } : {}),
    })
  }

  const signUp = async (name: string, email: string, password = PASSWORD): Promise<Response> =>
    request('/api/auth/sign-up/email', { body: { name, email, password, callbackURL: `${APP_ORIGIN}/welcome` } })

  const verifyLatest = async (email: string) => {
    const [mail] = await listDevMail(data, { to: email })
    const link = mail?.links[0]
    if (!link) throw new Error(`no verification email for ${email}`)
    const response = await request(link, { redirect: 'manual' })
    return { response, cookie: cookieFrom(response) }
  }

  const signUpVerified = async (name: string, email: string) => {
    const res = await signUp(name, email)
    if (res.status !== 200) throw new Error(`sign-up failed: ${res.status} ${await res.text()}`)
    return (await verifyLatest(email)).cookie
  }

  const createWorkspace = async (cookie: string, name: string, timezone = 'UTC') => {
    const slug = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${randomUUID().slice(0, 4)}`
    const res = await request('/api/auth/organization/create', { cookie, body: { name, slug, timezone } })
    if (res.status !== 200) throw new Error(`create workspace failed: ${res.status} ${await res.text()}`)
    const org = (await res.json()) as { id: string; slug: string }
    return { id: org.id, slug: org.slug }
  }

  return { app, env, data, auth, request, signUp, verifyLatest, signUpVerified, createWorkspace, drain: () => queue.drain() }
}
