import { randomUUID } from 'node:crypto'
import type { Db } from 'mongodb'
import { getMongoClient } from '../db/client.ts'

/** A fresh, uniquely named database on the shared test replica set. */
export async function getTestDb(): Promise<Db> {
  const uri = process.env.TEST_MONGODB_URI
  if (!uri) throw new Error('TEST_MONGODB_URI is not set; is the Mongo global setup configured?')
  const client = await getMongoClient(uri)
  return client.db(`autodm_test_${randomUUID().slice(0, 8)}`)
}
