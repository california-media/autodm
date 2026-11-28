import { MongoClient } from 'mongodb'
import type { Db } from 'mongodb'
import type { Env } from '../env.ts'

const clients = new Map<string, Promise<MongoClient>>()

/**
 * One client per URI for the lifetime of the process (Lambda instances reuse it across invocations).
 * Small pool: many Lambda instances share Atlas's connection cap.
 */
export function getMongoClient(uri: string): Promise<MongoClient> {
  let pending = clients.get(uri)
  if (!pending) {
    pending = new MongoClient(uri, { maxPoolSize: 3, appName: 'autodm' }).connect()
    pending.catch(() => clients.delete(uri))
    clients.set(uri, pending)
  }
  return pending
}

export async function getDb(env: Pick<Env, 'MONGODB_URI' | 'MONGODB_DB'>): Promise<Db> {
  const client = await getMongoClient(env.MONGODB_URI)
  return client.db(env.MONGODB_DB)
}

export async function closeMongo(): Promise<void> {
  const pending = [...clients.values()]
  clients.clear()
  await Promise.all(pending.map(async (p) => (await p.catch(() => undefined))?.close()))
}
