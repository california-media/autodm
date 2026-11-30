/**
 * npm run golive:indexes -- --stage prod --file .env.production
 * Creates (or updates) every database index the app relies on: duplicate protection and expiry.
 * Safe to run on every deploy.
 */
import { readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { closeMongo, ensureIndexes, getMongoClient } from '@autodm/core/db'
import { parseDotenv, parseStage } from './params.ts'

const { values: args } = parseArgs({ options: { stage: { type: 'string', default: 'prod' }, file: { type: 'string', default: '.env.production' } } })
const stage = parseStage(args.stage)
const values = parseDotenv(readFileSync(args.file, 'utf8'))
if (!values.MONGODB_URI || !values.MONGODB_DB) {
  console.error(`✗ ${args.file} needs MONGODB_URI and MONGODB_DB`)
  process.exit(1)
}
const client = await getMongoClient(values.MONGODB_URI)
const names = await ensureIndexes(client.db(values.MONGODB_DB))
console.log(`✓ ${names.length} indexes in place on ${values.MONGODB_DB} (${stage}).`)
await closeMongo()
