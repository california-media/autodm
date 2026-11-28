import type { Db } from 'mongodb'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { getTestDb } from '../testing/mongo.ts'
import { closeMongo } from './client.ts'
import { systemCollection } from './system.ts'

let db: Db
beforeAll(async () => {
  db = await getTestDb()
})
afterAll(closeMongo)

describe('systemCollection', () => {
  it('returns allow-listed system collections', () => {
    expect(systemCollection(db, 'spike_pings').collectionName).toBe('spike_pings')
  })

  it('refuses anything not on the allow-list', () => {
    expect(() => systemCollection(db, 'notes' as never)).toThrow()
  })
})
