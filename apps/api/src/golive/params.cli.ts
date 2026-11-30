/**
 * npm run golive:params -- --stage prod --file .env.production [--apply]
 * Checks the production settings file; with --apply, writes the secrets to AWS SSM (uses your AWS login).
 */
import { readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { SSMClient } from '@aws-sdk/client-ssm'
import { applyParams, deployCommand, maskValue, nextSteps, parseDotenv, parseStage, validateGoLive } from './params.ts'

const { values: args } = parseArgs({
  options: {
    stage: { type: 'string', default: 'prod' },
    file: { type: 'string', default: '.env.production' },
    apply: { type: 'boolean', default: false },
    'replace-secrets': { type: 'boolean', default: false },
  },
})
let stage: 'dev' | 'prod'
try {
  stage = parseStage(args.stage)
} catch (err) {
  console.error(`✗ ${(err as Error).message}`)
  process.exit(2)
}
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
  try {
    await applyParams(new SSMClient({}), params, { replaceSecrets: args['replace-secrets'] })
  } catch (err) {
    console.error(`✗ Nothing was written. ${(err as Error).message}`)
    process.exit(1)
  }
  console.log(`✓ Wrote ${params.length} parameters.`)
} else {
  console.log('\nDry run. Add --apply to write them to SSM.')
}
console.log('\nThen deploy (set ORIGIN_VERIFY_SECRET in your shell first):\n')
console.log(deployCommand(values, stage))
console.log('\nAfter deploying:')
nextSteps(stage, args.file).forEach((step, i) => console.log(`  ${i + 1}. ${step}`))
