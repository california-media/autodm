import { createAuth } from '@autodm/core/auth'
import type { Auth } from '@autodm/core/auth'
import { createDataAccess } from '@autodm/core/data'
import type { DataAccess } from '@autodm/core/data'
import { closeMongo, getMongoClient } from '@autodm/core/db'
import type { Db } from '@autodm/core/db'
import { loadEnv } from '@autodm/core/env'
import type { Env } from '@autodm/core/env'
import { createLogger } from '@autodm/core/log'
import { DevMailer } from '@autodm/core/mail'
import { InlineQueue } from '@autodm/core/queue'
import { getTestDb } from '@autodm/core/testing'
import { apiErrorSchema, healthResponseSchema, spikePingCreatedSchema, spikePingSchema } from '@autodm/shared'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildJobHandlers } from '../jobs.ts'
import { createApp } from './app.ts'

const APP_ORIGIN = 'https://app.example.test'
const logger = createLogger({ level: 'fatal' })
let db: Db
let data: DataAccess
let auth: Auth

function makeEnv(overrides: Record<string, string> = {}): Env {
  return loadEnv({
    APP_ORIGIN,
    API_ORIGIN: 'https://api.example.test',
    MONGODB_URI: 'mongodb://127.0.0.1:1',
    APP_VERSION: '1.2.3',
    COOKIE_DOMAIN: '.example.test',
    ENABLE_SPIKE_ROUTES: 'true',
    BETTER_AUTH_SECRET: 'b'.repeat(32),
    TOKEN_ENCRYPTION_KEYS: `k1:${Buffer.alloc(32, 7).toString('base64')}`,
    ...overrides,
  })
}

function makeApp(overrides: Record<string, string> = {}) {
  const queue: InlineQueue = new InlineQueue(() => buildJobHandlers({ data, env: makeEnv(overrides), queue }), { logger })
  return { app: createApp({ env: makeEnv(overrides), logger, data, queue, auth }), queue }
}

const fromApp = { Origin: APP_ORIGIN }

beforeAll(async () => {
  db = await getTestDb()
  data = await createDataAccess(async () => db)
  const client = await getMongoClient(process.env.TEST_MONGODB_URI ?? '')
  auth = createAuth({ db, client, env: makeEnv(), mailer: new DevMailer({ data, logger }) })
})
afterAll(closeMongo)

describe('health', () => {
  it('returns ok with version and a request id', async () => {
    const res = await makeApp().app.request('/v1/health')
    expect(res.status).toBe(200)
    expect(healthResponseSchema.parse(await res.json()).version).toBe('1.2.3')
    expect(res.headers.get('x-request-id')).toBeTruthy()
  })

  it('sends security headers', async () => {
    const res = await makeApp().app.request('/v1/health')
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
  })
})

describe('CORS', () => {
  it('allows credentialed requests from the app origin only', async () => {
    const { app } = makeApp()
    const pre = await app.request('/v1/health', {
      method: 'OPTIONS',
      headers: { Origin: APP_ORIGIN, 'Access-Control-Request-Method': 'POST' },
    })
    expect(pre.headers.get('access-control-allow-origin')).toBe(APP_ORIGIN)
    expect(pre.headers.get('access-control-allow-credentials')).toBe('true')

    const evil = await app.request('/v1/health', { headers: { Origin: 'https://evil.test' } })
    expect(evil.headers.get('access-control-allow-origin')).toBeNull()
  })

  // The website is on another subdomain in production, so the browser asks first for every method;
  // one missing here fails only in production ("Could not reach AutoDM" on Save draft used PUT).
  it('lets the app origin use every method the /v1 routes accept', async () => {
    const { app } = makeApp()
    const used = new Set(app.routes.filter((r) => r.path.startsWith('/v1/') && r.method !== 'ALL').map((r) => r.method))
    expect(used.has('PUT')).toBe(true)
    for (const method of used) {
      const pre = await app.request('/v1/health', {
        method: 'OPTIONS',
        headers: { Origin: APP_ORIGIN, 'Access-Control-Request-Method': method },
      })
      expect(pre.headers.get('access-control-allow-methods')?.split(','), method).toContain(method)
    }
  })
})

describe('mutating requests', () => {
  it('require the app Origin header', async () => {
    const { app } = makeApp()
    expect((await app.request('/v1/spike/pings', { method: 'POST' })).status).toBe(403)
    const evil = await app.request('/v1/spike/pings', { method: 'POST', headers: { Origin: 'https://evil.test' } })
    expect(evil.status).toBe(403)
    expect(apiErrorSchema.parse(await evil.json()).error.code).toBe('forbidden')
  })
})

describe('origin verification', () => {
  const secret = 'x'.repeat(32)

  it('rejects requests that did not come through CloudFront', async () => {
    const { app } = makeApp({ ORIGIN_VERIFY_SECRET: secret })
    expect((await app.request('/v1/health')).status).toBe(403)
    expect((await app.request('/v1/health', { headers: { 'x-origin-verify': 'y'.repeat(32) } })).status).toBe(403)
    expect((await app.request('/v1/health', { headers: { 'x-origin-verify': 'short' } })).status).toBe(403)
  })

  it('accepts the shared secret', async () => {
    const { app } = makeApp({ ORIGIN_VERIFY_SECRET: secret })
    expect((await app.request('/v1/health', { headers: { 'x-origin-verify': secret } })).status).toBe(200)
  })
})

describe('spike routes', () => {
  it('sets a cross-subdomain cookie and reads it back', async () => {
    const { app } = makeApp()
    const set = await app.request('/v1/spike/cookie', { method: 'POST', headers: fromApp })
    expect(set.status).toBe(204)
    const cookie = set.headers.get('set-cookie') ?? ''
    expect(cookie).toMatch(/^autodm_spike=1;/)
    for (const attr of [/Domain=\.example\.test/i, /HttpOnly/i, /Secure/i, /SameSite=Lax/i, /Max-Age=600/i, /Path=\//i]) {
      expect(cookie).toMatch(attr)
    }

    const without = await app.request('/v1/spike/cookie')
    expect(await without.json()).toEqual({ present: false })
    const withCookie = await app.request('/v1/spike/cookie', { headers: { Cookie: 'autodm_spike=1' } })
    expect(await withCookie.json()).toEqual({ present: true })
  })

  it('omits Domain when COOKIE_DOMAIN is unset', async () => {
    const env = loadEnv({
      APP_ORIGIN,
      API_ORIGIN: 'http://localhost:8787',
      MONGODB_URI: 'mongodb://x',
      ENABLE_SPIKE_ROUTES: 'true',
    BETTER_AUTH_SECRET: 'b'.repeat(32),
    TOKEN_ENCRYPTION_KEYS: `k1:${Buffer.alloc(32, 7).toString('base64')}`,
    })
    const app = createApp({ env, logger, data, auth, queue: new InlineQueue(() => ({}), { logger }) })
    const set = await app.request('/v1/spike/cookie', { method: 'POST', headers: fromApp })
    expect(set.headers.get('set-cookie')).not.toMatch(/Domain=/i)
  })

  it('round-trips a ping through the queue', async () => {
    const { app, queue } = makeApp()
    const created = await app.request('/v1/spike/pings', { method: 'POST', headers: fromApp })
    expect(created.status).toBe(201)
    const { id } = spikePingCreatedSchema.parse(await created.json())
    await queue.drain()
    const res = await app.request(`/v1/spike/pings/${id}`)
    expect(res.status).toBe(200)
    expect(spikePingSchema.parse(await res.json()).processedAt).not.toBeNull()
    expect((await app.request('/v1/spike/pings/0123456789abcdef01234567')).status).toBe(404)
  })

  it('does not exist when spike routes are disabled', async () => {
    const { app } = makeApp({ ENABLE_SPIKE_ROUTES: 'false' })
    const res = await app.request('/v1/spike/cookie')
    expect(res.status).toBe(404)
    expect(apiErrorSchema.parse(await res.json()).error.code).toBe('not_found')
  })
})

describe('request bodies', () => {
  it('reject non-JSON bodies on mutating requests', async () => {
    const { app } = makeApp()
    const res = await app.request('/v1/spike/pings', {
      method: 'POST',
      headers: { ...fromApp, 'content-type': 'text/plain', 'content-length': '2' },
      body: 'hi',
    })
    expect(res.status).toBe(415)
    expect(apiErrorSchema.parse(await res.json()).error.code).toBe('unsupported_media_type')
  })

  it('accept bodiless mutating requests and JSON bodies', async () => {
    const { app } = makeApp()
    expect((await app.request('/v1/spike/pings', { method: 'POST', headers: fromApp })).status).toBe(201)
    const json = await app.request('/v1/spike/pings', {
      method: 'POST',
      headers: { ...fromApp, 'content-type': 'application/json; charset=utf-8' },
      body: '{}',
    })
    expect(json.status).toBe(201)
  })

  it('accept an empty body a proxy re-sent as chunked, but still reject chunked non-JSON content (live tunnel)', async () => {
    const { app } = makeApp()
    const empty = await app.request('/v1/spike/pings', { method: 'POST', headers: { ...fromApp, 'transfer-encoding': 'chunked' }, body: '' })
    expect(empty.status).toBe(201)
    const text = await app.request('/v1/spike/pings', { method: 'POST', headers: { ...fromApp, 'transfer-encoding': 'chunked' }, body: 'hi' })
    expect(text.status).toBe(415)
  })
})

describe('errors', () => {
  it('hides unexpected errors behind a generic 500 without a stack', async () => {
    const { app } = makeApp()
    app.get('/v1/boom', () => {
      throw new Error('kaboom secret detail')
    })
    const res = await app.request('/v1/boom')
    expect(res.status).toBe(500)
    const body = (await res.json()) as Record<string, unknown>
    const parsed = apiErrorSchema.parse(body)
    expect(parsed.error.code).toBe('internal_error')
    expect(JSON.stringify(body)).not.toContain('kaboom')
    expect(JSON.stringify(body)).not.toContain('stack')
    expect(parsed.error.requestId).toBe(res.headers.get('x-request-id'))
  })
})
