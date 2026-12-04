import { GetParameterCommand, PutParameterCommand } from '@aws-sdk/client-ssm'
import { envSchema } from '@autodm/core/env'

/** Values the Lambdas read from SSM at cold start (everything secret, plus the database). */
export const SSM_KEYS = [
  'MONGODB_URI',
  'MONGODB_DB',
  'BETTER_AUTH_SECRET',
  'TOKEN_ENCRYPTION_KEYS',
  'SMTP_PASS',
  'GOOGLE_CLIENT_ID',
  'GOOGLE_CLIENT_SECRET',
  'META_APP_ID',
  'META_APP_SECRET',
  'META_WEBHOOK_VERIFY_TOKEN',
  'META_LOGIN_CONFIG_ID',
  // Instagram Login (no Facebook Page). The id lives in SSM like META_APP_ID, so no deploy can drop it.
  'INSTAGRAM_APP_ID',
  'INSTAGRAM_APP_SECRET',
] as const

/** Non-secret values passed to `cdk deploy` as environment variables. */
export const DEPLOY_KEYS = [
  'APP_ORIGIN',
  'API_ORIGIN',
  'COOKIE_DOMAIN',
  'API_DOMAIN_NAME',
  'API_CERTIFICATE_ARN',
  'MAIL_FROM',
  'SMTP_HOST',
  'SMTP_USER',
  'META_GRAPH_VERSION',
  // Which login new Instagram connections use; the stack passes INSTAGRAM_LOGIN=unified when it is unset.
  'INSTAGRAM_LOGIN',
] as const

const SECRET = /SECRET|PASS|KEYS|TOKEN|MONGODB_URI/
/** Required for going live on Instagram, even though the app could run without them. */
const REQUIRED_FOR_INSTAGRAM = ['META_APP_ID', 'META_APP_SECRET', 'META_WEBHOOK_VERIFY_TOKEN', 'META_LOGIN_CONFIG_ID', 'ORIGIN_VERIFY_SECRET', 'API_DOMAIN_NAME', 'API_CERTIFICATE_ARN'] as const

export interface SsmParam {
  name: string
  value: string
  secure: boolean
}

export function parseDotenv(text: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const eq = line.indexOf('=')
    if (eq <= 0) continue
    const key = line.slice(0, eq).trim()
    let value = line.slice(eq + 1).trim()
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1)
    out[key] = value
  }
  return out
}

export function maskValue(key: string, value: string): string {
  return SECRET.test(key) ? `${value.slice(0, 3)}•••••` : value
}

/**
 * Checks a production settings file exactly as the Lambdas will (the real env schema, production mode,
 * SQS queue), plus what going live on Instagram needs. Returns the SSM parameters to write.
 */
export function validateGoLive(values: Record<string, string>, stage: 'dev' | 'prod'): { errors: string[]; params: SsmParam[] } {
  const errors: string[] = []
  const parsed = envSchema.safeParse({
    MAIL_DRIVER: 'smtp',
    ...values,
    STAGE: stage,
    NODE_ENV: 'production',
    QUEUE_DRIVER: 'sqs',
    // Created by the stack; only its presence matters for this check.
    SQS_QUEUE_URL: values.SQS_QUEUE_URL ?? 'https://sqs.created-by-the-stack.invalid/queue',
  })
  if (!parsed.success) {
    for (const issue of parsed.error.issues) errors.push(`${issue.path.join('.') || '(file)'}: ${issue.message}`)
  }
  for (const key of REQUIRED_FOR_INSTAGRAM) {
    if (!values[key]) errors.push(`${key}: required to go live on Instagram`)
  }
  if (stage === 'prod' && values.ENABLE_MOCK_PROVIDER === 'true' && !errors.some((e) => e.startsWith('ENABLE_MOCK_PROVIDER'))) {
    errors.push('ENABLE_MOCK_PROVIDER: the practice account is not allowed on prod')
  }
  const params = SSM_KEYS.filter((k) => values[k]).map((k) => ({ name: `/autodm/${stage}/${k}`, value: values[k] as string, secure: k !== 'MONGODB_DB' }))
  return { errors: [...new Set(errors)], params }
}

export function parseStage(value: string | undefined): 'dev' | 'prod' {
  if (value === 'dev' || value === 'prod') return value
  throw new Error(`--stage must be dev or prod (got "${value ?? ''}")`)
}

type SsmClient = { send(command: GetParameterCommand | PutParameterCommand): Promise<unknown> }

async function currentValue(client: SsmClient, name: string): Promise<string | null> {
  try {
    const res = (await client.send(new GetParameterCommand({ Name: name, WithDecryption: true }))) as { Parameter?: { Value?: string } }
    return res.Parameter?.Value ?? null
  } catch (err) {
    if ((err as { name?: string }).name === 'ParameterNotFound') return null
    throw err
  }
}

/**
 * Secrets whose replacement breaks a running system: new encryption keys make every stored
 * Instagram access unreadable (all accounts must reconnect); a new sign-in secret signs everyone out.
 */
async function guardReplacement(client: SsmClient, p: SsmParam, opts: { replaceSecrets?: boolean }): Promise<void> {
  const key = p.name.split('/').pop()
  if (key !== 'TOKEN_ENCRYPTION_KEYS' && key !== 'BETTER_AUTH_SECRET') return
  const existing = await currentValue(client, p.name)
  if (existing === null || existing === p.value || opts.replaceSecrets) return
  if (key === 'TOKEN_ENCRYPTION_KEYS') {
    const next = new Set(p.value.split(',').map((e) => e.trim()))
    const kept = existing.split(',').every((e) => next.has(e.trim()))
    if (kept) return
    throw new Error(
      'TOKEN_ENCRYPTION_KEYS would drop the key production uses: every connected account would have to reconnect. ' +
        'To rotate, put the new key first and keep the old one after it (k2:…,k1:…). To replace anyway, pass --replace-secrets.',
    )
  }
  throw new Error('BETTER_AUTH_SECRET differs from production: replacing it signs everyone out. Pass --replace-secrets if that is intended.')
}

export async function applyParams(client: SsmClient, params: SsmParam[], opts: { replaceSecrets?: boolean } = {}): Promise<void> {
  // Check every guarded secret before writing anything, so a refusal leaves production untouched.
  for (const p of params) await guardReplacement(client, p, opts)
  for (const p of params) {
    await client.send(new PutParameterCommand({ Name: p.name, Value: p.value, Type: p.secure ? 'SecureString' : 'String', Overwrite: true }))
  }
}

/** What to do after `cdk deploy`, in order. */
export function nextSteps(stage: 'dev' | 'prod', file: string): string[] {
  return [
    'Point DNS: add a CNAME record for api.<domain> to the ApiDistributionDomain the deploy printed (not a Hostinger subdomain).',
    `Create the database indexes (they stop duplicate replies and expire old data): npm run golive:indexes -- --stage ${stage} --file ${file}`,
    'Build and upload the website: npm run golive:site -- --api https://api.<domain> --contact <your email>',
    'Check everything: npm run golive:check -- --api https://api.<domain> --app https://app.<domain> --file ' + file,
  ]
}

/** Single-quote a value for the shell only when it needs it. */
export function shellQuote(value: string): string {
  return /^[A-Za-z0-9_./:@,+=-]*$/.test(value) ? value : `'${value.replace(/'/g, `'\\''`)}'`
}

/** The `cdk deploy` line with this file's non-secret values. The origin secret is read from the shell. */
export function deployCommand(values: Record<string, string>, stage: 'dev' | 'prod'): string {
  const vars = [`STAGE=${stage}`, ...DEPLOY_KEYS.filter((k) => values[k]).map((k) => `${k}=${shellQuote(values[k] as string)}`)]
  if (values.META_APP_ID) vars.push(`META_APP_ID=${shellQuote(values.META_APP_ID)}`)
  vars.push('ORIGIN_VERIFY_SECRET="$ORIGIN_VERIFY_SECRET"')
  return ['cd infra && \\', ...vars.map((v) => `  ${v} \\`), '  npx cdk deploy'].join('\n')
}
