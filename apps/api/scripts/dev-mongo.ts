import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { MongoMemoryReplSet } from 'mongodb-memory-server'

/**
 * Local MongoDB (single-node replica set) persisted under .data/mongo. No install or Docker needed.
 * Uses port 27018 so it never collides with a MongoDB already running on the default 27017.
 */
const PORT = Number(process.env.DEV_MONGO_PORT ?? 27018)
const dbPath = fileURLToPath(new URL('../../../.data/mongo', import.meta.url))
mkdirSync(dbPath, { recursive: true })

const replSet = await MongoMemoryReplSet.create({
  replSet: { count: 1, name: 'rs0', storageEngine: 'wiredTiger' },
  instanceOpts: [{ port: PORT, dbPath }],
})

const uri = replSet.getUri()
if (!uri.includes(`:${PORT}/`)) {
  // mongodb-memory-server silently picks another port when the requested one is taken.
  await replSet.stop({ doCleanup: false })
  console.error(`Port ${PORT} is busy; set DEV_MONGO_PORT to a free port and update MONGODB_URI to match.`)
  process.exit(1)
}

console.log(`MongoDB ready: ${uri}`)
console.log('Press Ctrl+C to stop. Data is kept in .data/mongo')

const stop = async () => {
  await replSet.stop({ doCleanup: false })
  process.exit(0)
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
