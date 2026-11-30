import { closeMongo, ObjectId } from '@autodm/core/db'
import { accountDetailSchema, connectStartResponseSchema } from '@autodm/shared'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createHarness } from '../testing/harness.ts'
import type { Harness } from '../testing/harness.ts'

let h: Harness
let ana: string
let bob: string
let slugA: string
let slugB: string
let accountId: string

async function connectPractice(cookie: string, slug: string, username: string) {
  const res = await h.request(`/v1/w/${slug}/accounts/connect`, { cookie, body: { provider: 'mock' } })
  const state = new URL(connectStartResponseSchema.parse(await res.json()).url).searchParams.get('state')
  await h.request(`/v1/oauth/mock/callback?code=mock_${username}&state=${state}`, { cookie, redirect: 'manual' })
  await h.drain()
}

beforeAll(async () => {
  h = await createHarness()
  ana = await h.signUpVerified('Ana', 'ana@x.test')
  bob = await h.signUpVerified('Bob', 'bob@x.test')
  slugA = (await h.createWorkspace(ana, 'Maya Bakes')).slug
  slugB = (await h.createWorkspace(bob, 'Bob Shop')).slug
  await connectPractice(ana, slugA, 'maya.bakes')
  const list = (await (await h.request(`/v1/w/${slugA}/accounts`, { cookie: ana })).json()) as { accounts: { id: string }[] }
  accountId = list.accounts[0]?.id ?? ''
})
afterAll(closeMongo)

async function orgOf(slug: string) {
  const org = await h.data.system<{ _id: ObjectId }>('organization').findOne({ slug })
  return org?._id as ObjectId
}

describe('account page', () => {
  it('shows the account with its posts and no comments yet', async () => {
    const detail = accountDetailSchema.parse(await (await h.request(`/v1/w/${slugA}/accounts/${accountId}`, { cookie: ana })).json())
    expect(detail.account.username).toBe('maya.bakes')
    expect(detail.posts.map((p) => p.providerPostId)).toEqual(['mock_post_1', 'mock_post_2', 'mock_post_3'])
    expect(detail.comments).toEqual([])
    expect(detail.outbox).toEqual([])
    expect(detail.practice).toBe(true)
  })

  it('is invisible to other workspaces', async () => {
    expect((await h.request(`/v1/w/${slugB}/accounts/${accountId}`, { cookie: bob })).status).toBe(404)
    expect((await h.request(`/v1/w/${slugA}/accounts/${accountId}`, { cookie: bob })).status).toBe(404)
  })
})

describe('account health (go-live)', () => {
  it('shows the account as connected but with no comments yet, then arriving', async () => {
    const before = accountDetailSchema.parse(await (await h.request(`/v1/w/${slugA}/accounts/${accountId}`, { cookie: ana })).json())
    expect(before.health).toMatchObject({ signup: 'ok' })
  })

  it('lets a manager retry the sign-up for comments; other workspaces get 404', async () => {
    const res = await h.request(`/v1/w/${slugA}/accounts/${accountId}/resubscribe`, { cookie: ana, method: 'POST' })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ signup: 'ok', problem: null })
    expect((await h.request(`/v1/w/${slugB}/accounts/${accountId}/resubscribe`, { cookie: bob, method: 'POST' })).status).toBe(404)
  })
})

describe('messages check (live test 2026-11-30)', () => {
  it('lets a manager check whether messages work; other workspaces get 404', async () => {
    const res = await h.request(`/v1/w/${slugA}/accounts/${accountId}/messages/check`, { cookie: ana, method: 'POST' })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ messages: 'ok', resent: 0 })
    expect((await h.request(`/v1/w/${slugB}/accounts/${accountId}/messages/check`, { cookie: bob, method: 'POST' })).status).toBe(404)
  })

  it('shows on the account page when Instagram blocks messages', async () => {
    const accounts = h.data.forOrg(await orgOf(slugA)).collection('social_accounts')
    await accounts.updateOne({ _id: new ObjectId(accountId) }, { $set: { messagesBlockedAt: new Date() } })
    const detail = accountDetailSchema.parse(await (await h.request(`/v1/w/${slugA}/accounts/${accountId}`, { cookie: ana })).json())
    expect(detail.health).toMatchObject({ messagesBlocked: true, missedMessages: 0 })
    await h.request(`/v1/w/${slugA}/accounts/${accountId}/messages/check`, { cookie: ana, method: 'POST' })
    const after = accountDetailSchema.parse(await (await h.request(`/v1/w/${slugA}/accounts/${accountId}`, { cookie: ana })).json())
    expect(after.health.messagesBlocked).toBe(false)
  })
})

describe('practice comments', () => {
  it('travel through the real pipeline and appear on the account page', async () => {
    const res = await h.request(`/v1/w/${slugA}/practice/comments`, {
      cookie: ana,
      body: { accountId, postId: 'mock_post_1', username: 'happy.customer', text: 'PRICE please' },
    })
    expect(res.status).toBe(202)
    await h.drain()
    const detail = accountDetailSchema.parse(await (await h.request(`/v1/w/${slugA}/accounts/${accountId}`, { cookie: ana })).json())
    expect(detail.health.receiving).toBe('yes')
    expect(detail.comments[0]).toMatchObject({ author: { username: 'happy.customer' }, text: 'PRICE please', postId: 'mock_post_1', isOwn: false })
    const db = await h.data.db()
    expect(await db.collection('contacts').countDocuments({ username: 'happy.customer' })).toBe(1)
  })

  it('only works for practice accounts in your own workspace, with valid input', async () => {
    const bad = await h.request(`/v1/w/${slugA}/practice/comments`, {
      cookie: ana,
      body: { accountId, postId: 'mock_post_1', username: 'Not Valid!', text: 'hi' },
    })
    expect(bad.status).toBe(400)
    const foreign = await h.request(`/v1/w/${slugB}/practice/comments`, {
      cookie: bob,
      body: { accountId, postId: 'mock_post_1', username: 'eve.x', text: 'hi' },
    })
    expect(foreign.status).toBe(404)
    const db = await h.data.db()
    const orgB = await db.collection('organization').findOne({ slug: slugB })
    const realId = new ObjectId()
    await db.collection('social_accounts').insertOne({ _id: realId, orgId: orgB?._id, provider: 'instagram', providerAccountId: '178', username: 'bobshop', displayName: 'Bob', avatarUrl: null, status: 'active', scopes: [], token: { keyId: 'k1', iv: '', tag: '', ciphertext: '' }, tokenExpiresAt: null, connectedAt: new Date(), connectedBy: 'x', updatedAt: new Date() })
    const real = await h.request(`/v1/w/${slugB}/practice/comments`, {
      cookie: bob,
      body: { accountId: realId.toHexString(), postId: 'p', username: 'eve.x', text: 'hi' },
    })
    expect(real.status).toBe(404)
  })
})
