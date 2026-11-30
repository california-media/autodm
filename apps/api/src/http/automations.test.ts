import { closeMongo, ObjectId } from '@autodm/core/db'
import { accountDetailSchema, automationCreatedSchema, automationRunListSchema, automationDetailSchema, automationListSchema, connectStartResponseSchema, overviewSchema } from '@autodm/shared'
import { sampleForm } from '@autodm/shared/testing'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createHarness } from '../testing/harness.ts'
import type { Harness } from '../testing/harness.ts'

let h: Harness
let ana: string
let bob: string
let cy: string
let slugA: string
let slugB: string
let orgA: string
let accountId: string

beforeAll(async () => {
  h = await createHarness()
  ana = await h.signUpVerified('Ana', 'ana@x.test')
  bob = await h.signUpVerified('Bob', 'bob@x.test')
  cy = await h.signUpVerified('Cy', 'cy@x.test')
  const a = await h.createWorkspace(ana, 'Maya Bakes')
  slugA = a.slug
  orgA = a.id
  slugB = (await h.createWorkspace(bob, 'Bob Shop')).slug
  const cyUser = await h.data.system<{ _id: ObjectId }>('user').findOne({ email: 'cy@x.test' })
  await h.data.system('member').insertOne({ organizationId: new ObjectId(a.id), userId: cyUser?._id, role: 'member', createdAt: new Date() })
  const res = await h.request(`/v1/w/${slugA}/accounts/connect`, { cookie: ana, body: { provider: 'mock' } })
  const state = new URL(connectStartResponseSchema.parse(await res.json()).url).searchParams.get('state')
  await h.request(`/v1/oauth/mock/callback?code=mock_maya.bakes&state=${state}`, { cookie: ana, redirect: 'manual' })
  await h.drain()
  const list = (await (await h.request(`/v1/w/${slugA}/accounts`, { cookie: ana })).json()) as { accounts: { id: string }[] }
  accountId = list.accounts[0]?.id ?? ''
})
afterAll(closeMongo)

const base = () => `/v1/w/${slugA}/automations`
const overview = async () => overviewSchema.parse(await (await h.request(`/v1/w/${slugA}/overview`, { cookie: ana })).json()).checklist
async function create(name = 'Price list') {
  const res = await h.request(base(), { cookie: ana, body: sampleForm({ accountId, name }) })
  expect(res.status).toBe(201)
  return automationCreatedSchema.parse(await res.json()).id
}

describe('automations API', () => {
  it('creates, activates, edits, pauses, resumes, duplicates and deletes', async () => {
    expect(await overview()).toMatchObject({ automationCreated: false, automationActive: false, automationTested: false })
    const id = await create()
    expect(await overview()).toMatchObject({ automationCreated: true, automationActive: false })

    expect((await h.request(`${base()}/${id}/activate`, { cookie: ana, method: 'POST' })).status).toBe(200)
    expect(await overview()).toMatchObject({ automationActive: true })

    const edit = await h.request(`${base()}/${id}`, { cookie: ana, method: 'PUT', body: sampleForm({ accountId, name: 'Prices v2' }) })
    expect(edit.status).toBe(204)
    const detail = automationDetailSchema.parse(await (await h.request(`${base()}/${id}`, { cookie: ana })).json())
    expect(detail).toMatchObject({ automation: { name: 'Prices v2', status: 'active', activeVersion: 1 }, hasUnpublishedChanges: true })

    expect((await h.request(`${base()}/${id}/pause`, { cookie: ana, method: 'POST' })).status).toBe(204)
    expect((await h.request(`${base()}/${id}/resume`, { cookie: ana, method: 'POST' })).status).toBe(204)
    const dup = await h.request(`${base()}/${id}/duplicate`, { cookie: ana, method: 'POST' })
    expect(dup.status).toBe(201)
    const copyId = automationCreatedSchema.parse(await dup.json()).id

    expect((await h.request(`${base()}/${id}`, { cookie: ana, method: 'DELETE' })).status).toBe(204)
    const list = automationListSchema.parse(await (await h.request(base(), { cookie: ana })).json())
    expect(list.automations.map((a) => a.id)).toEqual([copyId])
    expect(list.automations[0]).toMatchObject({ name: 'Copy of Prices v2', status: 'draft', account: { username: 'maya.bakes', practice: true } })

    await h.data.forOrg(new ObjectId(orgA)).collection('automation_runs').insertOne({ automationId: new ObjectId(id), status: 'completed', createdAt: new Date() } as never)
    expect(await overview()).toMatchObject({ automationTested: true })
  })

  it('rejects an invalid form with field details', async () => {
    const res = await h.request(base(), { cookie: ana, body: sampleForm({ accountId, publicReply: { enabled: false, variants: [] }, dm: { ...sampleForm().dm, enabled: false } }) })
    expect(res.status).toBe(400)
  })

  it('lets agents look but not change anything', async () => {
    const id = await create('Agent test')
    expect((await h.request(base(), { cookie: cy })).status).toBe(200)
    expect((await h.request(base(), { cookie: cy, body: sampleForm({ accountId }) })).status).toBe(403)
    expect((await h.request(`${base()}/${id}/activate`, { cookie: cy, method: 'POST' })).status).toBe(403)
    expect((await h.request(`${base()}/${id}`, { cookie: cy, method: 'DELETE' })).status).toBe(403)
  })

  it('answers a practice comment through the background jobs', async () => {
    const id = await create('Live prices')
    await h.request(`${base()}/${id}/activate`, { cookie: ana, method: 'POST' })
    await h.request(`/v1/w/${slugA}/practice/comments`, { cookie: ana, body: { accountId, postId: 'mock_post_3', username: 'fan.one', text: 'PRICE?' } })
    await h.drain()
    const detail = accountDetailSchema.parse(await (await h.request(`/v1/w/${slugA}/accounts/${accountId}`, { cookie: ana })).json())
    expect(detail.outbox.map((o) => o.kind).sort()).toEqual(['private_reply', 'public_reply'])
  })

  it('shows recent runs with each step, and lets a practice follower tap the button', async () => {
    const res = await h.request(base(), {
      cookie: ana,
      body: sampleForm({ accountId, name: 'Gate', keywords: { ...sampleForm().keywords, include: ['GATE'] }, followGate: { ...sampleForm().followGate, enabled: true } }),
    })
    const id = automationCreatedSchema.parse(await res.json()).id
    await h.request(`${base()}/${id}/activate`, { cookie: ana, method: 'POST' })
    await h.request(`/v1/w/${slugA}/practice/comments`, { cookie: ana, body: { accountId, postId: 'mock_post_2', username: 'sam.nonfollower', text: 'gate' } })
    await h.drain()

    const detail = accountDetailSchema.parse(await (await h.request(`/v1/w/${slugA}/accounts/${accountId}`, { cookie: ana })).json())
    const prompt = detail.outbox.find((o) => o.kind === 'private_reply' && o.recipient === 'sam.nonfollower')
    const button = prompt?.buttons?.find((b) => b.type === 'postback')
    expect(button?.title).toBe("I'm following ✅")
    expect(prompt?.buttons?.[0]).toMatchObject({ type: 'url', title: 'Visit profile' })

    const tap = (follow: boolean) =>
      h.request(`/v1/w/${slugA}/practice/messages`, {
        cookie: ana,
        body: { accountId, username: 'sam.nonfollower', text: button?.title, payload: button?.payload, follow },
      })
    expect((await tap(true)).status).toBe(202)
    await h.drain()

    const runs = automationRunListSchema.parse(await (await h.request(`${base()}/${id}/runs`, { cookie: ana })).json())
    expect(runs.runs[0]).toMatchObject({ status: 'completed', contact: { username: 'sam.nonfollower' }, comment: { text: 'gate' } })
    expect(runs.runs[0]?.log.map((l) => l.kind)).toEqual(['public_reply', 'private_reply', 'wait_for_tap', 'wait_for_tap', 'follow_check', 'send_message', 'end'])
    expect((await h.request(`/v1/w/${slugB}/automations/${id}/runs`, { cookie: bob })).status).toBe(404)
  })

  it('keeps automations working after the account is disconnected and connected again (final review I5)', async () => {
    const res = await h.request(base(), { cookie: ana, body: sampleForm({ accountId, name: 'Relink', keywords: { ...sampleForm().keywords, include: ['RELINK'] } }) })
    const id = automationCreatedSchema.parse(await res.json()).id
    await h.request(`${base()}/${id}/activate`, { cookie: ana, method: 'POST' })
    expect((await h.request(`/v1/w/${slugA}/accounts/${accountId}`, { cookie: ana, method: 'DELETE' })).status).toBe(204)
    const start = await h.request(`/v1/w/${slugA}/accounts/connect`, { cookie: ana, body: { provider: 'mock' } })
    const state = new URL(connectStartResponseSchema.parse(await start.json()).url).searchParams.get('state')
    await h.request(`/v1/oauth/mock/callback?code=mock_maya.bakes&state=${state}`, { cookie: ana, redirect: 'manual' })
    await h.drain()
    const list = (await (await h.request(`/v1/w/${slugA}/accounts`, { cookie: ana })).json()) as { accounts: { id: string }[] }
    const newId = list.accounts[0]?.id ?? ''
    expect(newId).not.toBe(accountId)
    const detail = automationDetailSchema.parse(await (await h.request(`${base()}/${id}`, { cookie: ana })).json())
    expect(detail.automation.form.accountId).toBe(newId)
    await h.request(`/v1/w/${slugA}/practice/comments`, { cookie: ana, body: { accountId: newId, postId: 'mock_post_1', username: 'back.again', text: 'relink' } })
    await h.drain()
    const runs = automationRunListSchema.parse(await (await h.request(`${base()}/${id}/runs`, { cookie: ana })).json())
    expect(runs.runs[0]?.status).toBe('completed')
    accountId = newId
  })

  it('is invisible to other workspaces', async () => {
    const id = await create('Private')
    expect((await h.request(`/v1/w/${slugB}/automations/${id}`, { cookie: bob })).status).toBe(404)
    expect((await h.request(`${base()}/${id}`, { cookie: bob })).status).toBe(404)
    expect((await h.request(`/v1/w/${slugB}/automations`, { cookie: bob, body: sampleForm({ accountId }) })).status).toBe(400)
  })

  it('lets a manager send a failed run again (live test 2026-11-30)', async () => {
    const created = await h.request(base(), {
      cookie: ana,
      body: sampleForm({ accountId, name: 'Again', keywords: { ...sampleForm().keywords, include: ['AGAIN'] } }),
    })
    const id = automationCreatedSchema.parse(await created.json()).id
    await h.request(`${base()}/${id}/activate`, { cookie: ana, method: 'POST' })
    await h.request(`/v1/w/${slugA}/practice/comments`, { cookie: ana, body: { accountId, postId: 'mock_post_1', username: 'missed.one', text: 'AGAIN' } })
    await h.drain()
    // As if Instagram had refused the message.
    await h.data.forOrg(new ObjectId(orgA)).collection('automation_runs').updateOne({ automationId: new ObjectId(id) }, { $set: { status: 'failed', error: 'messages_access_off' } })
    const before = automationRunListSchema.parse(await (await h.request(`${base()}/${id}/runs`, { cookie: ana })).json())
    expect(before.runs[0]).toMatchObject({ status: 'failed', canRetry: true })
    const retry = `${base()}/${id}/runs/${before.runs[0]?.id}/retry`
    expect((await h.request(retry, { cookie: cy, method: 'POST' })).status).toBe(403)
    expect((await h.request(`/v1/w/${slugB}/automations/${id}/runs/${before.runs[0]?.id}/retry`, { cookie: bob, method: 'POST' })).status).toBe(404)
    expect((await h.request(`${base()}/${id}/runs/${'0'.repeat(24)}/retry`, { cookie: ana, method: 'POST' })).status).toBe(404)
    const res = await h.request(retry, { cookie: ana, method: 'POST' })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ retried: true })
    await h.drain()
    const after = automationRunListSchema.parse(await (await h.request(`${base()}/${id}/runs`, { cookie: ana })).json())
    expect(after.runs[0]).toMatchObject({ status: 'completed', canRetry: false })
    expect(await (await h.request(retry, { cookie: ana, method: 'POST' })).json()).toEqual({ retried: false })
  })
})
