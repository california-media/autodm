import { closeMongo } from '@autodm/core/db'
import { ObjectId } from '@autodm/core/db'
import { apiErrorSchema, auditPageSchema, overviewSchema, workspaceListSchema, workspaceSchema } from '@autodm/shared'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createHarness } from '../testing/harness.ts'
import type { Harness } from '../testing/harness.ts'

let h: Harness
let ana: string
let bob: string
let cy: string
let slugA: string
let slugB: string

beforeAll(async () => {
  h = await createHarness()
  ana = await h.signUpVerified('Ana', 'ana@x.test')
  bob = await h.signUpVerified('Bob', 'bob@x.test')
  cy = await h.signUpVerified('Cy', 'cy@x.test')
  const a = await h.createWorkspace(ana, 'Maya Bakes')
  slugA = a.slug
  slugB = (await h.createWorkspace(bob, 'Bob Shop')).slug
  // Cy joins Ana's workspace as an agent (Better Auth role "member").
  const cyUser = await h.data.system<{ _id: ObjectId }>('user').findOne({ email: 'cy@x.test' })
  await h.data.system('member').insertOne({
    organizationId: new ObjectId(a.id),
    userId: cyUser?._id,
    role: 'member',
    createdAt: new Date(),
  })
})
afterAll(closeMongo)

describe('tenant isolation', () => {
  it("hides other workspaces entirely (404, not 403)", async () => {
    for (const path of [`/v1/w/${slugB}`, `/v1/w/${slugB}/overview`, `/v1/w/${slugB}/audit`]) {
      const res = await h.request(path, { cookie: ana })
      expect(res.status).toBe(404)
      expect(apiErrorSchema.parse(await res.json()).error.code).toBe('not_found')
    }
    const patch = await h.request(`/v1/w/${slugB}`, { method: 'PATCH', cookie: ana, body: { name: 'Hijacked' } })
    expect(patch.status).toBe(404)
    expect((await h.request('/v1/w/does-not-exist', { cookie: ana })).status).toBe(404)
  })

  it('requires a session', async () => {
    expect((await h.request(`/v1/w/${slugA}`)).status).toBe(401)
    expect((await h.request('/v1/workspaces')).status).toBe(401)
  })
})

describe('workspace details', () => {
  it('lists only my workspaces', async () => {
    const list = workspaceListSchema.parse(await (await h.request('/v1/workspaces', { cookie: ana })).json())
    expect(list.workspaces.map((w) => w.slug)).toEqual([slugA])
    expect(list.workspaces[0]?.role).toBe('owner')
  })

  it('returns role and a fresh 14-day trial', async () => {
    const ws = workspaceSchema.parse(await (await h.request(`/v1/w/${slugA}`, { cookie: ana })).json())
    expect(ws).toMatchObject({ slug: slugA, name: 'Maya Bakes', role: 'owner', timezone: 'UTC' })
    expect(ws.trial).toMatchObject({ daysLeft: 14, active: true })
    const asAgent = workspaceSchema.parse(await (await h.request(`/v1/w/${slugA}`, { cookie: cy })).json())
    expect(asAgent.role).toBe('member')
  })

  it('reports the setup checklist honestly', async () => {
    const overview = overviewSchema.parse(await (await h.request(`/v1/w/${slugA}/overview`, { cookie: ana })).json())
    expect(overview.checklist).toEqual({
      accountConnected: false,
      automationCreated: false,
      automationTested: false,
      automationActive: false,
    })
    expect(overview.accounts).toBe(0)
  })
})

describe('settings', () => {
  it('lets owners update name and time zone, validating input', async () => {
    const ok = await h.request(`/v1/w/${slugA}`, { method: 'PATCH', cookie: ana, body: { timezone: 'Asia/Dubai' } })
    expect(ok.status).toBe(200)
    expect(workspaceSchema.parse(await ok.json()).timezone).toBe('Asia/Dubai')
    const bad = await h.request(`/v1/w/${slugA}`, { method: 'PATCH', cookie: ana, body: { timezone: 'Mars/Base' } })
    expect(bad.status).toBe(400)
    expect(apiErrorSchema.parse(await bad.json()).error.code).toBe('validation_failed')
    const empty = await h.request(`/v1/w/${slugA}`, { method: 'PATCH', cookie: ana, body: {} })
    expect(empty.status).toBe(400)
  })

  it('stops agents from changing settings or reading the activity log', async () => {
    expect((await h.request(`/v1/w/${slugA}`, { method: 'PATCH', cookie: cy, body: { name: 'Nope' } })).status).toBe(403)
    expect((await h.request(`/v1/w/${slugA}/audit`, { cookie: cy })).status).toBe(403)
    expect((await h.request(`/v1/w/${slugA}/overview`, { cookie: cy })).status).toBe(200)
  })
})

describe('activity log', () => {
  it('records creation and updates with actor names, newest first', async () => {
    const page = auditPageSchema.parse(await (await h.request(`/v1/w/${slugA}/audit`, { cookie: ana })).json())
    expect(page.items.map((i) => i.action)).toEqual(['workspace.updated', 'workspace.created'])
    expect(page.items[0]?.actor.name).toBe('Ana')
    expect(page.items[0]?.meta).toMatchObject({ changed: ['timezone'] })
    expect(page.nextBefore).toBeNull()
  })

  it('pages with a before cursor', async () => {
    await h.request(`/v1/w/${slugA}`, { method: 'PATCH', cookie: ana, body: { name: 'Maya Bakes Co' } })
    const first = auditPageSchema.parse(await (await h.request(`/v1/w/${slugA}/audit?limit=2`, { cookie: ana })).json())
    expect(first.items).toHaveLength(2)
    expect(first.nextBefore).not.toBeNull()
    const second = auditPageSchema.parse(
      await (await h.request(`/v1/w/${slugA}/audit?limit=2&before=${first.nextBefore}`, { cookie: ana })).json(),
    )
    expect(second.items.map((i) => i.action)).toEqual(['workspace.created'])
    expect(second.nextBefore).toBeNull()
  })

  it("never shows another workspace's entries", async () => {
    const page = auditPageSchema.parse(await (await h.request(`/v1/w/${slugA}/audit`, { cookie: ana })).json())
    expect(JSON.stringify(page)).not.toContain('Bob Shop')
  })
})
