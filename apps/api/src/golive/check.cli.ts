/** npm run golive:check -- --api https://api.<domain> --app https://app.<domain> --file .env.production */
import { readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { runChecks } from './check.ts'
import { parseDotenv } from './params.ts'

const { values: args } = parseArgs({ options: { api: { type: 'string' }, app: { type: 'string' }, file: { type: 'string', default: '.env.production' } } })
// The verify token comes from the settings file, so it never lands in shell history.
const token = parseDotenv(readFileSync(args.file, 'utf8')).META_WEBHOOK_VERIFY_TOKEN
if (!args.api || !args.app || !token) {
  console.error('Usage: npm run golive:check -- --api https://api.<domain> --app https://app.<domain> --file .env.production (with META_WEBHOOK_VERIFY_TOKEN set)')
  process.exit(2)
}
const results = await runChecks({ api: args.api, app: args.app, verifyToken: token })
for (const r of results) console.log(`${r.ok ? '✓' : '✗'} ${r.name}: ${r.detail}`)
process.exit(results.every((r) => r.ok) ? 0 : 1)
