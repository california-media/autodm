import { ObjectId } from '../db/index.ts'
import type { Db } from 'mongodb'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { closeMongo } from '../db/client.ts'
import type { TenantDoc } from '../db/tenant.ts'
import { getTestDb } from '../testing/mongo.ts'
import { createDataAccess } from './access.ts'

type Note = TenantDoc & { text: string }
let db: Db
beforeAll(async () => {
  db = await getTestDb()
})
afterAll(closeMongo)

describe('DataAccess', () => {
  it('scopes tenant data per org', async () => {
    const data = await createDataAccess(async () => db)
    const orgA = new ObjectId()
    const orgB = new ObjectId()
    await data.forOrg(orgA).collection<Note>('notes').insertOne({ text: 'a' })
    expect(await data.forOrg(orgB).collection<Note>('notes').countDocuments({})).toBe(0)
    expect(await data.forOrg(orgA).collection<Note>('notes').countDocuments({})).toBe(1)
  })

  it('only opens allow-listed system collections', async () => {
    const data = await createDataAccess(async () => db)
    expect(data.system('spike_pings').collectionName).toBe('spike_pings')
    expect(() => data.system('notes' as never)).toThrow()
  })

  it('exposes the underlying database to core services only through db()', async () => {
    const data = await createDataAccess(async () => db)
    expect((await data.db()).databaseName).toBe(db.databaseName)
  })
})
