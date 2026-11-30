/** npm run golive:check -- --api https://api.<domain> --app https://app.<domain> --token <META_WEBHOOK_VERIFY_TOKEN> */
import { parseArgs } from 'node:util'
import { runChecks } from './check.ts'

const { values: args } = parseArgs({ options: { api: { type: 'string' }, app: { type: 'string' }, token: { type: 'string' } } })
if (!args.api || !args.app || !args.token) {
  console.error('Usage: npm run golive:check -- --api https://api.<domain> --app https://app.<domain> --token <verify token>')
  process.exit(2)
}
const results = await runChecks({ api: args.api, app: args.app, verifyToken: args.token })
for (const r of results) console.log(`${r.ok ? '✓' : '✗'} ${r.name}: ${r.detail}`)
process.exit(results.every((r) => r.ok) ? 0 : 1)
