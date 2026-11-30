/** npm run golive:site -- --api https://api.<domain> → dist/hostinger-site.zip (upload and extract in the subdomain's folder). */
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'

const { values: args } = parseArgs({ options: { api: { type: 'string' } } })
if (!args.api || !/^https:\/\//.test(args.api)) {
  console.error('Usage: npm run golive:site -- --api https://api.<domain>')
  process.exit(2)
}
const root = resolve(import.meta.dirname, '../../../..')
execFileSync('npm', ['run', 'build', '-w', '@autodm/web'], { cwd: root, stdio: 'inherit', env: { ...process.env, VITE_API_URL: args.api } })
mkdirSync(resolve(root, 'dist'), { recursive: true })
const zip = resolve(root, 'dist/hostinger-site.zip')
rmSync(zip, { force: true })
// -r recursive, includes the hidden .htaccess; run inside dist so paths are relative.
execFileSync('zip', ['-r', '-q', zip, '.'], { cwd: resolve(root, 'apps/web/dist'), stdio: 'inherit' })
console.log(`✓ ${zip}: upload it to the subdomain's folder in hPanel → File Manager and extract it there.`)
