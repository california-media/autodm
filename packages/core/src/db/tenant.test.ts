import { ObjectId } from 'mongodb'
import type { Db } from 'mongodb'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { TenantViolationError } from '../errors.ts'
import { getTestDb } from '../testing/mongo.ts'
import { closeMongo } from './client.ts'
import { forOrg } from './tenant.ts'
import type { TenantDoc } from './tenant.ts'

type Note = TenantDoc & { text: string }

let db: Db
const orgA = new ObjectId()
const orgB = new ObjectId()

beforeAll(async () => {
  db = await getTestDb()
})
afterAll(closeMongo)

describe('forOrg isolation', () => {
  it('stamps orgId on insert and hides the document from other orgs', async () => {
    const a = forOrg(db, orgA).collection<Note>('notes')
    const b = forOrg(db, orgB).collection<Note>('notes')
    const id = await a.insertOne({ text: 'hello' })

    expect((await a.findOne({ _id: id }))?.orgId.equals(orgA)).toBe(true)
    expect(await b.findOne({ _id: id })).toBeNull()
    expect(await b.find({}).toArray()).toEqual([])
    expect(await b.countDocuments({})).toBe(0)
  })

  it('prevents other orgs from updating or deleting', async () => {
    const a = forOrg(db, orgA).collection<Note>('notes')
    const b = forOrg(db, orgB).collection<Note>('notes')
    const id = await a.insertOne({ text: 'mine' })

    expect((await b.updateOne({ _id: id }, { $set: { text: 'x' } })).matchedCount).toBe(0)
    expect((await b.updateMany({}, { $set: { text: 'x' } })).matchedCount).toBe(0)
    expect((await b.deleteOne({ _id: id })).deletedCount).toBe(0)
    expect((await b.deleteMany({})).deletedCount).toBe(0)
    expect((await a.findOne({ _id: id }))?.text).toBe('mine')
  })

  it('scopes aggregation pipelines to the org', async () => {
    const a = forOrg(db, orgA).collection<Note>('agg')
    await a.insertMany([{ text: '1' }, { text: '2' }])
    const b = forOrg(db, orgB).collection<Note>('agg')
    expect(await b.aggregate([{ $match: {} }]).toArray()).toEqual([])
    expect(await a.aggregate([{ $count: 'n' }]).toArray()).toEqual([{ n: 2 }])
  })

  it('keeps orgId on upserted documents', async () => {
    const a = forOrg(db, orgA).collection<Note>('upserts')
    await a.updateOne({ text: 'new' }, { $set: { text: 'new' } }, { upsert: true })
    expect((await a.findOne({ text: 'new' }))?.orgId.equals(orgA)).toBe(true)
  })
})

describe('forOrg guards', () => {
  const a = () => forOrg(db, orgA).collection<Note>('guards')

  it('rejects orgId anywhere in a filter', async () => {
    expect(() => a().find({ $or: [{ orgId: orgB }] } as never)).toThrow(TenantViolationError)
    expect(() => a().find({ orgId: orgB } as never)).toThrow(TenantViolationError)
    expect(() => a().find({ $and: [{ text: 'x' }, { $nor: [{ 'orgId.x': 1 }] }] } as never)).toThrow(
      TenantViolationError,
    )
    await expect(a().findOne({ orgId: orgB } as never)).rejects.toThrow(TenantViolationError)
    await expect(a().deleteMany({ orgId: orgB } as never)).rejects.toThrow(TenantViolationError)
  })

  it('rejects updates that touch orgId', async () => {
    const id = await a().insertOne({ text: 'x' })
    await expect(a().updateOne({ _id: id }, { $set: { orgId: orgB } } as never)).rejects.toThrow(
      TenantViolationError,
    )
    await expect(a().updateOne({ _id: id }, { $unset: { orgId: '' } } as never)).rejects.toThrow(
      TenantViolationError,
    )
    await expect(a().updateMany({}, { $rename: { text: 'orgId' } } as never)).rejects.toThrow(
      TenantViolationError,
    )
    await expect(a().updateOne({ _id: id }, { text: 'replace' } as never)).rejects.toThrow(TenantViolationError)
  })

  it('rejects inserts that carry their own orgId', async () => {
    await expect(a().insertOne({ text: 'x', orgId: orgB } as never)).rejects.toThrow(TenantViolationError)
    await expect(a().insertMany([{ text: 'ok' }, { text: 'x', orgId: orgB } as never])).rejects.toThrow(
      TenantViolationError,
    )
  })

  it('rejects cross-collection and write stages in pipelines', () => {
    const lookup = { $lookup: { from: 'notes', localField: 'x', foreignField: 'y', as: 'z' } }
    expect(() => a().aggregate([lookup])).toThrow(TenantViolationError)
    expect(() => a().aggregate([{ $facet: { x: [lookup] } }])).toThrow(TenantViolationError)
    expect(() => a().aggregate([{ $unionWith: 'notes' }])).toThrow(TenantViolationError)
    expect(() => a().aggregate([{ $out: 'other' }])).toThrow(TenantViolationError)
    expect(() => a().aggregate([{ $merge: { into: 'other' } }])).toThrow(TenantViolationError)
    expect(() => a().aggregate([{ $graphLookup: {} }])).toThrow(TenantViolationError)
  })
})

describe('forOrg cannot be escaped through cursors or exotic values (final review #1)', () => {
  const a = () => forOrg(db, orgA).collection<Note>('escape')
  const b = () => forOrg(db, orgB).collection<Note>('escape')

  it('returns cursors without filter or pipeline builders', async () => {
    await b().insertOne({ text: 'org B secret' })
    const find = a().find({}) as unknown as Record<string, unknown>
    for (const method of ['filter', 'clone', 'map', 'addCursorFlag']) expect(find[method]).toBeUndefined()
    const agg = a().aggregate([]) as unknown as Record<string, unknown>
    for (const method of ['addStage', 'lookup', 'unionWith', 'out', 'match', 'clone', 'map']) {
      expect(agg[method]).toBeUndefined()
    }
    expect((await a().find({}).sort({ text: 1 }).limit(5).toArray()).map((d) => d.text)).not.toContain('org B secret')
  })

  it('rejects class instances, Maps and toBSON objects anywhere in filters and updates', async () => {
    class Patch {
      constructor(
        readonly orgId: ObjectId,
        readonly text: string,
      ) {}
    }
    const id = await a().insertOne({ text: 'mine' })
    await expect(a().updateOne({ _id: id }, { $set: new Patch(orgB, 'moved') } as never)).rejects.toThrow(
      TenantViolationError,
    )
    await expect(a().updateOne({ _id: id }, { $set: new Map([['orgId', orgB]]) } as never)).rejects.toThrow(
      TenantViolationError,
    )
    await expect(
      a().updateOne({ _id: id }, { $set: { toBSON: () => ({ orgId: orgB }) } } as never),
    ).rejects.toThrow(TenantViolationError)
    expect(() => a().find(new Map([['text', 'x']]) as never)).toThrow(TenantViolationError)
    expect((await a().findOne({ _id: id }))?.orgId.equals(orgA)).toBe(true)
  })

  it('rejects inserts and pipelines that smuggle values through toBSON', async () => {
    await expect(a().insertOne({ text: 'x', toBSON: () => ({ text: 'x', orgId: orgB }) } as never)).rejects.toThrow(
      TenantViolationError,
    )
    expect(() => a().aggregate([{ $match: { toBSON: () => ({}) } }])).toThrow(TenantViolationError)
  })

  it('still accepts ordinary BSON values', async () => {
    const when = new Date()
    const id = await a().insertOne({ text: 'dated', at: when, tag: /x/i, raw: new Uint8Array([1]) } as never)
    expect(await a().findOne({ _id: id, at: when } as never)).not.toBeNull()
  })
})
