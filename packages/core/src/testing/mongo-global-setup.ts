import { MongoMemoryReplSet } from 'mongodb-memory-server'

let replSet: MongoMemoryReplSet | undefined

/** Vitest global setup: one in-memory replica set shared by every test file in the project. */
export async function setup(): Promise<void> {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } })
  process.env.TEST_MONGODB_URI = replSet.getUri()
}

export async function teardown(): Promise<void> {
  await replSet?.stop()
}
