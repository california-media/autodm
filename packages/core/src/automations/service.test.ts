import { sampleForm } from '@autodm/shared/testing'
import type { Db } from 'mongodb'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createDataAccess } from '../data/access.ts'
import type { DataAccess } from '../data/access.ts'
import { closeMongo, ObjectId } from '../db/index.ts'
import type { TenantDoc, TenantScope } from '../db/index.ts'
import { ensureIndexes } from '../db/indexes.ts'
import { encryptSecret, parseKeyring } from '../security/crypto.ts'
import { getTestDb } from '../testing/mongo.ts'
import {
  activateAutomation,
  archiveAutomation,
  createAutomation,
  duplicateAutomation,
  getAutomation,
  listAutomations,
  pauseAutomation,
  resumeAutomation,
  updateDraft,
} from './service.ts'
import type { AutomationVersionDoc } from './service.ts'

const keyring = parseKeyring(`k1:${Buffer.alloc(32, 1).toString('base64')}`)
let db: Db
let data: DataAccess
let scope: TenantScope
let accountId: string

async function seedAccount(s: TenantScope, username: string, status = 'active') {
  return s.collection('social_accounts').insertOne({
    provider: 'mock', providerAccountId: `mock:${username}:${new ObjectId().toHexString()}`, username, displayName: username, avatarUrl: null, status,
    scopes: [], token: encryptSecret('t', keyring), tokenExpiresAt: null, connectedAt: new Date(), connectedBy: 'u', updatedAt: new Date(),
  } as never)
}

beforeAll(async () => {
  db = await getTestDb()
  await ensureIndexes(db)
  data = await createDataAccess(async () => db)
})
beforeEach(async () => {
  scope = data.forOrg(new ObjectId())
  accountId = (await seedAccount(scope, 'maya.bakes')).toHexString()
})
afterAll(closeMongo)

describe('automations', () => {
  it('starts as a draft with no live version', async () => {
    const { id } = await createAutomation(scope, 'u1', sampleForm({ accountId }))
    const { automation, hasUnpublishedChanges } = await getAutomation(scope, id)
    expect(automation).toMatchObject({ name: 'Price list', status: 'draft', activeVersion: null, trigger: null })
    expect(hasUnpublishedChanges).toBe(false)
  })

  it('refuses an account from another workspace', async () => {
    const foreign = await seedAccount(data.forOrg(new ObjectId()), 'other')
    await expect(createAutomation(scope, 'u1', sampleForm({ accountId: foreign.toHexString() }))).rejects.toMatchObject({ code: 'validation_failed' })
  })

  it('activates as version 1 and copies the trigger for matching', async () => {
    const { id } = await createAutomation(scope, 'u1', sampleForm({ accountId }))
    await activateAutomation(scope, id, 'u1')
    const { automation } = await getAutomation(scope, id)
    expect(automation).toMatchObject({ status: 'active', activeVersion: 1 })
    expect(automation.trigger).toMatchObject({ postScope: 'all', keywords: { include: ['PRICE'] } })
    expect(automation.trigger?.accountId.toHexString()).toBe(accountId)
    const version = await scope.collection<AutomationVersionDoc>('automation_versions').findOne({ automationId: new ObjectId(id), n: 1 })
    expect(version?.graph.nodes.map((n) => n.type)).toEqual(['trigger', 'public_reply', 'private_reply', 'end'])
    const audit = await scope.collection<TenantDoc & { action: string }>('audit_logs').find({}).sort({ _id: 1 }).toArray()
    expect(audit.map((a) => a.action)).toEqual(['automation.created', 'automation.activated'])
  })

  it('keeps the live version running while edits wait in the draft (review focus 5)', async () => {
    const { id } = await createAutomation(scope, 'u1', sampleForm({ accountId }))
    await activateAutomation(scope, id, 'u1')
    await updateDraft(scope, id, sampleForm({ accountId, keywords: { ...sampleForm().keywords, include: ['LINK'] } }))
    let view = await getAutomation(scope, id)
    expect(view.hasUnpublishedChanges).toBe(true)
    expect(view.automation.status).toBe('active')
    expect(view.automation.trigger?.keywords.include).toEqual(['PRICE'])
    expect(view.automation.form.keywords.include).toEqual(['LINK'])

    await activateAutomation(scope, id, 'u1')
    view = await getAutomation(scope, id)
    expect(view.hasUnpublishedChanges).toBe(false)
    expect(view.automation).toMatchObject({ activeVersion: 2, trigger: { keywords: { include: ['LINK'] } } })
  })

  it('will not activate on an account that needs reconnecting', async () => {
    const stale = (await seedAccount(scope, 'stale', 'expired')).toHexString()
    const { id } = await createAutomation(scope, 'u1', sampleForm({ accountId: stale }))
    await expect(activateAutomation(scope, id, 'u1')).rejects.toMatchObject({ code: 'validation_failed' })
  })

  it('pauses, resumes, duplicates and archives', async () => {
    const { id } = await createAutomation(scope, 'u1', sampleForm({ accountId }))
    await expect(pauseAutomation(scope, id, 'u1')).rejects.toMatchObject({ code: 'validation_failed' }) // drafts can't pause
    await activateAutomation(scope, id, 'u1')
    await pauseAutomation(scope, id, 'u1')
    expect((await getAutomation(scope, id)).automation.status).toBe('paused')
    await resumeAutomation(scope, id, 'u1')
    expect((await getAutomation(scope, id)).automation.status).toBe('active')

    const copy = await duplicateAutomation(scope, id, 'u1')
    expect((await getAutomation(scope, copy.id)).automation).toMatchObject({ name: 'Copy of Price list', status: 'draft', activeVersion: null })

    await archiveAutomation(scope, id, 'u1')
    expect((await listAutomations(scope)).map((a) => a.id)).toEqual([copy.id])
    await expect(getAutomation(scope, id)).rejects.toMatchObject({ code: 'not_found' })
  })

  it('warns when another active automation could answer the same comments', async () => {
    const first = await createAutomation(scope, 'u1', sampleForm({ accountId, name: 'Prices' }))
    await activateAutomation(scope, first.id, 'u1')
    const second = await createAutomation(scope, 'u1', sampleForm({ accountId, name: 'Price again' }))
    const unrelated = await createAutomation(scope, 'u1', sampleForm({ accountId, name: 'Links', keywords: { ...sampleForm().keywords, include: ['link'] } }))
    expect((await getAutomation(scope, second.id)).overlaps).toEqual(['Prices'])
    expect((await getAutomation(scope, unrelated.id)).overlaps).toEqual([])
    expect((await getAutomation(scope, first.id)).overlaps).toEqual([])
  })

  it('lists with the account and a trigger summary', async () => {
    await createAutomation(scope, 'u1', sampleForm({ accountId }))
    const [item] = await listAutomations(scope)
    expect(item).toMatchObject({ name: 'Price list', status: 'draft', account: { username: 'maya.bakes' }, trigger: { keywords: ['PRICE'], posts: 'all' } })
  })
})
