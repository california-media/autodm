/**
 * npm run golive:params -- --stage prod --file .env.production [--apply]
 * Checks the production settings file; with --apply, writes the secrets to AWS SSM (uses your AWS login).
 */
import { readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { SSMClient } from '@aws-sdk/client-ssm'
import { applyParams, deployCommand, maskValue, parseDotenv, validateGoLive } from './params.ts'

const { values: args } = parseArgs({
  options: { stage: { type: 'string', default: 'prod' }, file: { type: 'string', default: '.env.production' }, apply: { type: 'boolean', default: false } },
})
const stage = args.stage === 'dev' ? 'dev' : 'prod'
const values = parseDotenv(readFileSync(args.file, 'utf8'))
const { errors, params } = validateGoLive(values, stage)

if (errors.length) {
  console.error(`✗ ${args.file} is not ready for ${stage}:`)
  for (const e of errors) console.error(`  - ${e}`)
  process.exit(1)
}
console.log(`✓ ${args.file} is ready for ${stage}. SSM parameters:`)
for (const p of params) console.log(`  ${p.name} = ${maskValue(p.name, p.value)} (${p.secure ? 'SecureString' : 'String'})`)

if (args.apply) {
  await applyParams(new SSMClient({}), params)
  console.log(`✓ Wrote ${params.length} parameters.`)
} else {
  console.log('\nDry run. Add --apply to write them to SSM.')
}
console.log('\nThen deploy (set ORIGIN_VERIFY_SECRET in your shell first):\n')
console.log(deployCommand(values, stage))
