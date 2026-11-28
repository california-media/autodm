import type { Db } from 'mongodb'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { getTestDb } from '../testing/mongo.ts'
import { closeMongo } from './client.ts'
import { INDEXES, assertTenantIndexes, ensureIndexes } from './indexes.ts'

let db: Db
beforeAll(async () => {
  db = await getTestDb()
})
afterAll(closeMongo)

describe('index registry', () => {
  it('rejects tenant indexes that do not lead with orgId, naming the collection and index', () => {
    expect(() =>
      assertTenantIndexes([{ collection: 'c', key: { createdAt: 1 }, options: { name: 'i' }, tenant: true }]),
    ).toThrow(/c.*i/)
    expect(() =>
      assertTenantIndexes([
        { collection: 'c', key: { orgId: 1, createdAt: 1 }, options: { name: 'ok' }, tenant: true },
      ]),
    ).not.toThrow()
  })

  it('every registered index passes the tenant rule', () => {
    expect(() => assertTenantIndexes(INDEXES)).not.toThrow()
  })

  it('creates registered indexes idempotently', async () => {
    expect(await ensureIndexes(db)).toContain('ttl_createdAt')
    expect(await ensureIndexes(db)).toContain('ttl_createdAt')
    const info = await db.collection('spike_pings').indexes()
    expect(info.find((i) => i.name === 'ttl_createdAt')?.expireAfterSeconds).toBe(86400)
  })
})
