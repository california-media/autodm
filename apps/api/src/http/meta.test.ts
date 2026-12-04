import { createHmac } from 'node:crypto'
import { closeMongo, ObjectId } from '@autodm/core/db'
import { encryptSecret, parseKeyring } from '@autodm/core/security'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createHarness } from '../testing/harness.ts'
import type { Harness } from '../testing/harness.ts'

const SECRET = 'meta-app-secret'
const IG_USER = '17841400000000001'
let h: Harness

const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64url')
function signedRequest(payload: Record<string, unknown>, secret = SECRET): string {
  const body = b64url(JSON.stringify(payload))
  return `${b64url(createHmac('sha256', secret).update(body).digest())}.${body}`
}
const form = (signed: string) => ({
  method: 'POST',
  headers: { 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ signed_request: signed }).toString(),
})

async function seedInstagramAccount(orgId: ObjectId) {
  const db = await h.data.db()
  const keyring = parseKeyring(h.env.TOKEN_ENCRYPTION_KEYS)
  await db.collection('social_accounts').insertOne({
    orgId,
    provider: 'instagram',
    providerAccountId: IG_USER,
    username: 'maya.bakes',
    displayName: 'Maya',
    avatarUrl: null,
    status: 'active',
    scopes: [],
    token: encryptSecret('IGQV', keyring),
    tokenExpiresAt: null,
    connectedAt: new Date(),
    connectedBy: 'u',
    updatedAt: new Date(),
  })
}

beforeAll(async () => {
  h = await createHarness({ META_APP_ID: '123', META_APP_SECRET: SECRET, META_WEBHOOK_VERIFY_TOKEN: 'verify-me', META_LOGIN_CONFIG_ID: 'cfg' })
})
afterAll(closeMongo)

describe('Meta callbacks', () => {
  it('rejects a forged signed_request', async () => {
    const res = await h.app.request('/meta/data-deletion', form(signedRequest({ algorithm: 'HMAC-SHA256', user_id: IG_USER }, 'wrong')))
    expect(res.status).toBe(400)
  })

  it('data deletion disconnects the Instagram user everywhere and returns a status link and code', async () => {
    // Raw ids: the unique index allows one workspace per account, so seed one, delete, then check the audit trail.
    const orgA = new ObjectId()
    await seedInstagramAccount(orgA)
    const res = await h.app.request('/meta/data-deletion', form(signedRequest({ algorithm: 'HMAC-SHA256', user_id: IG_USER })))
    expect(res.status).toBe(200)
    const body = (await res.json()) as { url: string; confirmation_code: string }
    expect(body.confirmation_code).toMatch(/^[A-Za-z0-9_-]{16,}$/)
    expect(body.url).toBe(`${h.env.APP_ORIGIN}/data-deletion/status?code=${body.confirmation_code}`)
    const db = await h.data.db()
    expect(await db.collection('social_accounts').countDocuments({ providerAccountId: IG_USER })).toBe(0)
    const audit = await db.collection('audit_logs').findOne({ orgId: orgA, action: 'account.disconnected' })
    expect(audit?.meta).toMatchObject({ reason: 'data_deletion' })
    const status = await h.app.request(`/meta/data-deletion/${body.confirmation_code}`)
    expect(await status.json()).toEqual({ code: body.confirmation_code, status: 'completed' })
  })

  it("data deletion also removes the account's comments, contacts, posts and stored events (final review #1)", async () => {
    const orgId = new ObjectId()
    await seedInstagramAccount(orgId)
    const db = await h.data.db()
    const account = await db.collection('social_accounts').findOne({ orgId })
    for (const col of ['comments', 'contacts', 'social_posts', 'practice_outbox']) {
      await db.collection(col).insertOne({ orgId, accountId: account?._id, marker: 'x' })
    }
    await db.collection('webhook_events').insertOne({ provider: 'instagram', dedupeKey: 'comment:zz', accountProviderId: IG_USER, event: {}, status: 'processed', receivedAt: new Date() })
    const res = await h.app.request('/meta/data-deletion', form(signedRequest({ algorithm: 'HMAC-SHA256', user_id: IG_USER })))
    expect(res.status).toBe(200)
    for (const col of ['comments', 'contacts', 'social_posts', 'practice_outbox']) {
      expect(await db.collection(col).countDocuments({ orgId })).toBe(0)
    }
    expect(await db.collection('webhook_events').countDocuments({ accountProviderId: IG_USER })).toBe(0)
  })

  it('says honestly when a deletion request matches no connected account (unified review I2)', async () => {
    const res = await h.app.request('/meta/data-deletion', form(signedRequest({ algorithm: 'HMAC-SHA256', user_id: 'nobody-we-know' })))
    const body = (await res.json()) as { confirmation_code: string }
    const status = await h.app.request(`/meta/data-deletion/${body.confirmation_code}`)
    expect(await status.json()).toEqual({ code: body.confirmation_code, status: 'not_found' })
  })

  it('finds the account by the id of whoever logged in for it (unified review I2)', async () => {
    const orgId = new ObjectId()
    await seedInstagramAccount(orgId)
    const db = await h.data.db()
    await db.collection('social_accounts').updateOne({ orgId }, { $set: { providerTokenOwnerId: 'owner-555' } })
    await h.app.request('/meta/deauthorize', form(signedRequest({ algorithm: 'HMAC-SHA256', user_id: 'owner-555' })))
    expect(await db.collection('social_accounts').countDocuments({ orgId })).toBe(0)
  })

  it('finds the account by its app-scoped id too (final review #4)', async () => {
    const orgId = new ObjectId()
    await seedInstagramAccount(orgId)
    const db = await h.data.db()
    await db.collection('social_accounts').updateOne({ orgId }, { $set: { providerScopedId: 'scoped_123' } })
    await h.app.request('/meta/deauthorize', form(signedRequest({ algorithm: 'HMAC-SHA256', user_id: 'scoped_123' })))
    expect(await db.collection('social_accounts').countDocuments({ orgId })).toBe(0)
  })

  it('deauthorize disconnects the account', async () => {
    await seedInstagramAccount(new ObjectId())
    const res = await h.app.request('/meta/deauthorize', form(signedRequest({ algorithm: 'HMAC-SHA256', user_id: IG_USER })))
    expect(res.status).toBe(200)
    expect(await (await h.data.db()).collection('social_accounts').countDocuments({ providerAccountId: IG_USER })).toBe(0)
  })

  it('does not exist without Meta settings', async () => {
    const plain = await createHarness()
    expect((await plain.app.request('/meta/deauthorize', form('x.y'))).status).toBe(404)
  })
})

// Option C: people who connected with Instagram Login remove AutoDM in Instagram; Meta then signs these
// callbacks with the Instagram app secret.
describe('Meta callbacks for Instagram Login', () => {
  it('accepts requests signed with the Instagram app secret as well as the Meta app secret', async () => {
    const both = await createHarness({
      META_APP_ID: '123',
      META_APP_SECRET: SECRET,
      META_WEBHOOK_VERIFY_TOKEN: 'verify-me',
      META_LOGIN_CONFIG_ID: 'cfg',
      INSTAGRAM_APP_ID: 'ig-app',
      INSTAGRAM_APP_SECRET: 'ig-app-secret',
    })
    const viaInstagram = await both.app.request('/meta/deauthorize', form(signedRequest({ algorithm: 'HMAC-SHA256', user_id: IG_USER }, 'ig-app-secret')))
    const viaMeta = await both.app.request('/meta/deauthorize', form(signedRequest({ algorithm: 'HMAC-SHA256', user_id: IG_USER })))
    const forged = await both.app.request('/meta/deauthorize', form(signedRequest({ algorithm: 'HMAC-SHA256', user_id: IG_USER }, 'wrong')))
    expect([viaInstagram.status, viaMeta.status, forged.status]).toEqual([200, 200, 400])
  })
})
