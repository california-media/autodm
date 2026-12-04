import { closeMongo, ObjectId } from '@autodm/core/db'
import { accountListSchema, auditPageSchema, connectStartResponseSchema, overviewSchema, providerCatalogSchema } from '@autodm/shared'
import type { Db } from 'mongodb'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { APP_ORIGIN, createHarness } from '../testing/harness.ts'
import type { Harness } from '../testing/harness.ts'

let h: Harness
let db: Db
let ana: string
let bob: string
let cy: string
let slugA: string
let slugB: string

async function startConnect(cookie: string, slug: string): Promise<string> {
  const res = await h.request(`/v1/w/${slug}/accounts/connect`, { cookie, body: { provider: 'mock' } })
  expect(res.status).toBe(200)
  const { url } = connectStartResponseSchema.parse(await res.json())
  return new URL(url).searchParams.get('state') ?? ''
}

async function callback(cookie: string, query: string): Promise<string | null> {
  const res = await h.request(`/v1/oauth/mock/callback?${query}`, { cookie, redirect: 'manual' })
  expect(res.status).toBe(302)
  return res.headers.get('location')
}

async function connect(cookie: string, slug: string, username: string) {
  const state = await startConnect(cookie, slug)
  return callback(cookie, `code=mock_${username}&state=${state}`)
}

const accounts = async (cookie: string, slug: string) =>
  accountListSchema.parse(await (await h.request(`/v1/w/${slug}/accounts`, { cookie })).json()).accounts

beforeAll(async () => {
  // The one-trial-per-account rule applies only once billing exists.
  h = await createHarness({ BILLING_ENABLED: 'true' })
  db = await h.data.db()
  ana = await h.signUpVerified('Ana', 'ana@x.test')
  bob = await h.signUpVerified('Bob', 'bob@x.test')
  cy = await h.signUpVerified('Cy', 'cy@x.test')
  const a = await h.createWorkspace(ana, 'Maya Bakes')
  slugA = a.slug
  slugB = (await h.createWorkspace(bob, 'Bob Shop')).slug
  const cyUser = await h.data.system<{ _id: ObjectId }>('user').findOne({ email: 'cy@x.test' })
  await h.data.system('member').insertOne({ organizationId: new ObjectId(a.id), userId: cyUser?._id, role: 'member', createdAt: new Date() })
})
afterAll(closeMongo)

describe('connecting the practice Instagram account', () => {
  it('connects through the full OAuth-shaped flow and never exposes the token', async () => {
    expect(await connect(ana, slugA, 'maya.bakes')).toBe(`${APP_ORIGIN}/w/${slugA}/accounts?connect=connected`)
    const list = await accounts(ana, slugA)
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ provider: 'mock', username: 'maya.bakes', status: 'active' })
    expect(list[0]?.capabilities).toContain('private_reply')
    expect(JSON.stringify(list)).not.toMatch(/token|ciphertext/i)

    const raw = await db.collection('social_accounts').findOne({ providerAccountId: 'mock:maya.bakes' })
    expect(raw?.token?.ciphertext).toBeTruthy()
    expect(raw?.token?.keyId).toBe('k1')
  })

  it('loads the account’s posts in the background after connecting', async () => {
    await h.drain()
    const posts = await db.collection('social_posts').find({ providerPostId: /^mock_post_/ }).toArray()
    expect(posts.length).toBe(3)
  })

  it('marks the checklist step done and logs the connection', async () => {
    const overview = overviewSchema.parse(await (await h.request(`/v1/w/${slugA}/overview`, { cookie: ana })).json())
    expect(overview.checklist.accountConnected).toBe(true)
    expect(overview.accounts).toBe(1)
    const audit = auditPageSchema.parse(await (await h.request(`/v1/w/${slugA}/audit`, { cookie: ana })).json())
    expect(audit.items[0]).toMatchObject({ action: 'account.connected', meta: { username: 'maya.bakes' } })
  })
})

describe('state protection', () => {
  it('refuses a reused state', async () => {
    const state = await startConnect(ana, slugA)
    await callback(ana, `code=mock_reuse.one&state=${state}`)
    expect(await callback(ana, `code=mock_reuse.one&state=${state}`)).toBe(`${APP_ORIGIN}/app?connect=invalid_state`)
  })

  it("refuses a state completed by someone else's session", async () => {
    const state = await startConnect(ana, slugA)
    expect(await callback(bob, `code=mock_steal.me&state=${state}`)).toBe(`${APP_ORIGIN}/app?connect=invalid_state`)
    expect((await accounts(bob, slugB)).some((a) => a.username === 'steal.me')).toBe(false)
  })

  it('refuses an expired state', async () => {
    const state = await startConnect(ana, slugA)
    await db.collection('oauth_states').updateOne({ _id: state as never }, { $set: { expiresAt: new Date(Date.now() - 1000) } })
    expect(await callback(ana, `code=mock_late.one&state=${state}`)).toBe(`${APP_ORIGIN}/app?connect=invalid_state`)
  })

  it('refuses when the person lost access to the workspace mid-flow', async () => {
    const state = await startConnect(ana, slugA)
    const anaUser = await h.data.system<{ _id: ObjectId }>('user').findOne({ email: 'ana@x.test' })
    const member = await h.data.system<{ _id: ObjectId }>('member').findOne({ userId: anaUser?._id })
    await h.data.system('member').deleteOne({ _id: member?._id })
    expect(await callback(ana, `code=mock_gone.one&state=${state}`)).toBe(`${APP_ORIGIN}/app?connect=not_found`)
    await h.data.system('member').insertOne({ ...member })
  })

  it('reports a cancelled consent', async () => {
    const state = await startConnect(ana, slugA)
    expect(await callback(ana, `error=access_denied&state=${state}`)).toBe(`${APP_ORIGIN}/w/${slugA}/accounts?connect=cancelled`)
  })
})

describe('connecting several accounts at once (unified review I1)', () => {
  it('connects every account shared on the login screen', async () => {
    expect(await connect(ana, slugA, 'shop.one,shop.two')).toBe(`${APP_ORIGIN}/w/${slugA}/accounts?connect=connected`)
    const names = (await accounts(ana, slugA)).map((a) => a.username)
    expect(names).toEqual(expect.arrayContaining(['shop.one', 'shop.two']))
  })

  it('still connects the free ones when one of them belongs to another workspace', async () => {
    expect(await connect(bob, slugB, 'shop.one,bob.own')).toBe(`${APP_ORIGIN}/w/${slugB}/accounts?connect=connected`)
    expect((await accounts(bob, slugB)).map((a) => a.username)).toContain('bob.own')
  })
})

describe('one workspace per account, one trial per account', () => {
  it('rejects an account already connected to another workspace', async () => {
    expect(await connect(bob, slugB, 'maya.bakes')).toBe(`${APP_ORIGIN}/w/${slugB}/accounts?connect=account_in_use`)
  })

  it('rejects a second free trial for the same account after it moves', async () => {
    const [maya] = (await accounts(ana, slugA)).filter((a) => a.username === 'maya.bakes')
    expect((await h.request(`/v1/w/${slugA}/accounts/${maya?.id}`, { method: 'DELETE', cookie: ana })).status).toBe(204)
    expect(await connect(bob, slugB, 'maya.bakes')).toBe(`${APP_ORIGIN}/w/${slugB}/accounts?connect=trial_already_used`)
  })

  it('lets the original workspace reconnect it', async () => {
    expect(await connect(ana, slugA, 'maya.bakes')).toBe(`${APP_ORIGIN}/w/${slugA}/accounts?connect=connected`)
    expect(await connect(ana, slugA, 'maya.bakes')).toBe(`${APP_ORIGIN}/w/${slugA}/accounts?connect=connected`)
    expect((await accounts(ana, slugA)).filter((a) => a.username === 'maya.bakes')).toHaveLength(1)
  })
})

describe('permissions and catalog', () => {
  it('lets agents view but not connect or disconnect', async () => {
    expect((await accounts(cy, slugA)).length).toBeGreaterThan(0)
    expect((await h.request(`/v1/w/${slugA}/accounts/connect`, { cookie: cy, body: { provider: 'mock' } })).status).toBe(403)
    const [first] = await accounts(cy, slugA)
    expect((await h.request(`/v1/w/${slugA}/accounts/${first?.id}`, { method: 'DELETE', cookie: cy })).status).toBe(403)
  })

  it("can't touch another workspace's accounts", async () => {
    const [first] = await accounts(ana, slugA)
    expect((await h.request(`/v1/w/${slugB}/accounts/${first?.id}`, { method: 'DELETE', cookie: bob })).status).toBe(404)
    expect((await accounts(ana, slugA)).some((a) => a.id === first?.id)).toBe(true)
  })

  it('refuses platforms that are not available and lists the catalog', async () => {
    expect((await h.request(`/v1/w/${slugA}/accounts/connect`, { cookie: ana, body: { provider: 'instagram' } })).status).toBe(404)
    const catalog = providerCatalogSchema.parse(await (await h.request(`/v1/w/${slugA}/providers`, { cookie: ana })).json())
    expect(catalog.providers.find((p) => p.id === 'instagram')?.available).toBe(false)
  })

  it('sends signed-out visitors of the callback to sign in', async () => {
    const res = await h.request('/v1/oauth/mock/callback?code=mock_x.y.z&state=abc', { redirect: 'manual' })
    expect(res.headers.get('location')).toBe(`${APP_ORIGIN}/sign-in`)
  })
})

describe('without billing (go-live final review I1)', () => {
  it('lets an account move to another workspace without a trial check', async () => {
    h = await createHarness()
    const owner = await h.signUpVerified('Owner', 'owner@x.test')
    const first = (await h.createWorkspace(owner, 'First Shop')).slug
    const second = (await h.createWorkspace(owner, 'Second Shop')).slug
    expect(await connect(owner, first, 'moving.account')).toBe(`${APP_ORIGIN}/w/${first}/accounts?connect=connected`)
    const [acct] = await accounts(owner, first)
    expect((await h.request(`/v1/w/${first}/accounts/${acct?.id}`, { method: 'DELETE', cookie: owner })).status).toBe(204)
    expect(await connect(owner, second, 'moving.account')).toBe(`${APP_ORIGIN}/w/${second}/accounts?connect=connected`)
  })
})

// Option C (2026-12-04): Instagram Login runs next to Unified Login; a connection can ask for it.
describe('choosing the Instagram login for a connection', () => {
  it("opens Instagram's own login when the connection asks for it, Facebook's otherwise, and remembers the choice", async () => {
    const both = await createHarness({
      META_APP_ID: 'app-1',
      META_APP_SECRET: 'meta-secret',
      META_WEBHOOK_VERIFY_TOKEN: 'verify',
      META_LOGIN_CONFIG_ID: 'cfg-1',
      INSTAGRAM_APP_ID: 'ig-app-1',
      INSTAGRAM_APP_SECRET: 'ig-secret',
    })
    const cookie = await both.signUpVerified('Ida', 'ida@x.test')
    const { slug } = await both.createWorkspace(cookie, 'Ida Shop')
    const start = async (body: Record<string, string>) => {
      const res = await both.request(`/v1/w/${slug}/accounts/connect`, { cookie, body })
      expect(res.status).toBe(200)
      return new URL(connectStartResponseSchema.parse(await res.json()).url)
    }
    expect((await start({ provider: 'instagram' })).host).toBe('www.facebook.com')
    const viaInstagram = await start({ provider: 'instagram', via: 'instagram' })
    expect(viaInstagram.host).toBe('www.instagram.com')
    expect(viaInstagram.searchParams.get('redirect_uri')).toBe(`${both.env.API_ORIGIN}/v1/oauth/instagram/callback`)
    // The callback finishes with the login the connection started with.
    const state = await both.data.system<{ _id: string; via?: string }>('oauth_states').findOne({ _id: viaInstagram.searchParams.get('state') ?? '' })
    expect(state?.via).toBe('instagram')
    expect((await both.request(`/v1/w/${slug}/accounts/connect`, { cookie, body: { provider: 'instagram', via: 'tiktok' } })).status).toBe(400)
  })

  // Review 2026-12-04: a deploy that flips INSTAGRAM_LOGIN mid-connection can't make the callback use the other login.
  it('remembers the login the setting chose when the connection started, not only an asked-for one', async () => {
    const meta = { META_APP_ID: 'app-1', META_APP_SECRET: 'meta-secret', META_WEBHOOK_VERIFY_TOKEN: 'verify', META_LOGIN_CONFIG_ID: 'cfg-1' }
    const ig = { INSTAGRAM_APP_ID: 'ig-app-1', INSTAGRAM_APP_SECRET: 'ig-secret' }
    for (const [login, host] of [
      ['unified', 'www.facebook.com'],
      ['instagram', 'www.instagram.com'],
    ] as const) {
      const hx = await createHarness({ ...meta, ...ig, INSTAGRAM_LOGIN: login })
      const cookie = await hx.signUpVerified('Ida', `ida.${login}@x.test`)
      const { slug } = await hx.createWorkspace(cookie, 'Ida Shop')
      const res = await hx.request(`/v1/w/${slug}/accounts/connect`, { cookie, body: { provider: 'instagram' } })
      expect(res.status).toBe(200)
      const url = new URL(connectStartResponseSchema.parse(await res.json()).url)
      expect(url.host).toBe(host)
      const state = await hx.data.system<{ _id: string; via?: string }>('oauth_states').findOne({ _id: url.searchParams.get('state') ?? '' })
      expect(state?.via).toBe(login)
    }
  })

  it('refuses a login that is not set up before storing a connection attempt', async () => {
    const unifiedOnly = await createHarness({
      META_APP_ID: 'app-1',
      META_APP_SECRET: 'meta-secret',
      META_WEBHOOK_VERIFY_TOKEN: 'verify',
      META_LOGIN_CONFIG_ID: 'cfg-1',
    })
    const cookie = await unifiedOnly.signUpVerified('Uma', 'uma@x.test')
    const { slug } = await unifiedOnly.createWorkspace(cookie, 'Uma Shop')
    const res = await unifiedOnly.request(`/v1/w/${slug}/accounts/connect`, { cookie, body: { provider: 'instagram', via: 'instagram' } })
    expect(res.status).toBe(404)
    expect(await unifiedOnly.data.system('oauth_states').countDocuments({})).toBe(0)
  })
})
