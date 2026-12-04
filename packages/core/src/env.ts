import { z } from 'zod'

export const envShape = {
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  STAGE: z.enum(['local', 'dev', 'prod']).default('local'),
  APP_VERSION: z.string().min(1).default('0.0.0-dev'),
  APP_ORIGIN: z.url({ protocol: /^https?$/ }).transform((v) => new URL(v).origin),
  API_ORIGIN: z.url({ protocol: /^https?$/ }).transform((v) => new URL(v).origin),
  COOKIE_DOMAIN: z.string().startsWith('.', 'Must start with "."').optional(),
  MONGODB_URI: z
    .string()
    .refine((v) => v.startsWith('mongodb://') || v.startsWith('mongodb+srv://'), {
      message: 'Must start with mongodb:// or mongodb+srv://',
    }),
  MONGODB_DB: z.string().min(1).default('autodm'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  QUEUE_DRIVER: z.enum(['inline', 'sqs']).default('inline'),
  /** Local server: check for new comments every N seconds (0 = off). Covers missing webhooks before App Review. */
  COMMENT_POLL_SECONDS: z.coerce.number().int().min(0).max(3600).default(0),
  SQS_QUEUE_URL: z.url().optional(),
  ORIGIN_VERIFY_SECRET: z.string().min(32, 'Must be at least 32 characters').optional(),
  ENABLE_SPIKE_ROUTES: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  BETTER_AUTH_SECRET: z.string().min(32, 'Must be at least 32 characters'),
  TOKEN_ENCRYPTION_KEYS: z
    .string()
    .refine(isValidKeyring, 'Must be a comma list of keyId:base64 entries, each decoding to 32 bytes'),
  MAIL_DRIVER: z.enum(['dev', 'smtp']).default('dev'),
  MAIL_FROM: z.string().min(3).default('AutoDM <no-reply@localhost>'),
  SMTP_HOST: z.string().min(1).optional(),
  SMTP_PORT: z.coerce.number().int().positive().default(465),
  SMTP_USER: z.string().min(1).optional(),
  SMTP_PASS: z.string().min(1).optional(),
  GOOGLE_CLIENT_ID: z.string().min(1).optional(),
  GOOGLE_CLIENT_SECRET: z.string().min(1).optional(),
  ENABLE_MOCK_PROVIDER: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  /** Off until billing exists: the trial is recorded but never stops replies, and no countdown shows. */
  BILLING_ENABLED: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  META_APP_ID: z.string().min(1).optional(),
  META_APP_SECRET: z.string().min(1).optional(),
  META_WEBHOOK_VERIFY_TOKEN: z.string().min(1).optional(),
  /** Unified Login configuration id (Meta dashboard → Instagram use case → API setup with Unified login). */
  META_LOGIN_CONFIG_ID: z.string().min(1).optional(),
  /** Optional: the Instagram app secret ("API setup with Instagram login"), also accepted on webhook signatures. */
  INSTAGRAM_APP_SECRET: z.string().min(1).optional(),
  /** Instagram Login (no Facebook Page): the Instagram app ID from the "API setup with Instagram login" tab. */
  INSTAGRAM_APP_ID: z.string().min(1).optional(),
  /**
   * Which login "Connect Instagram" uses for new connections: `unified` (Facebook Login for Business) or
   * `instagram` (Instagram Login, like ManyChat). Accounts already connected keep working either way.
   */
  INSTAGRAM_LOGIN: z.enum(['unified', 'instagram']).default('unified'),
  META_GRAPH_VERSION: z.string().regex(/^v\d+\.\d+$/, 'Must look like v27.0').default('v27.0'),
}

const KEY_ID = /^[A-Za-z0-9_-]{1,32}$/

/** `id:base64` entries; the first is the active key. Each key must be exactly 32 bytes (AES-256). */
function isValidKeyring(spec: string): boolean {
  const entries = spec.split(',').map((e) => e.trim())
  return (
    entries.length > 0 &&
    entries.every((entry) => {
      const sep = entry.indexOf(':')
      if (sep <= 0) return false
      const id = entry.slice(0, sep)
      const key = entry.slice(sep + 1)
      return KEY_ID.test(id) && /^[A-Za-z0-9+/]+={0,2}$/.test(key) && Buffer.from(key, 'base64').length === 32
    })
  )
}

export const envSchema = z.object(envShape).superRefine((env, ctx) => {
  if (env.QUEUE_DRIVER === 'sqs' && !env.SQS_QUEUE_URL) {
    ctx.addIssue({ code: 'custom', path: ['SQS_QUEUE_URL'], message: 'Required when QUEUE_DRIVER=sqs' })
  }
  if (env.STAGE !== 'local' && !env.ORIGIN_VERIFY_SECRET) {
    ctx.addIssue({ code: 'custom', path: ['ORIGIN_VERIFY_SECRET'], message: 'Required when STAGE is not local' })
  }
  // Dev-only features must never be reachable on a deployed stage.
  if (env.MAIL_DRIVER === 'dev' && env.STAGE !== 'local') {
    ctx.addIssue({ code: 'custom', path: ['MAIL_DRIVER'], message: 'Only allowed when STAGE=local' })
  } else if (env.MAIL_DRIVER === 'dev' && env.NODE_ENV === 'production') {
    // Defence in depth: a server that forgot STAGE must still never expose the test inbox (it holds reset links).
    ctx.addIssue({ code: 'custom', path: ['MAIL_DRIVER'], message: 'Not allowed when NODE_ENV=production' })
  }
  if (env.ENABLE_MOCK_PROVIDER && env.STAGE === 'prod') {
    ctx.addIssue({ code: 'custom', path: ['ENABLE_MOCK_PROVIDER'], message: 'Not allowed when STAGE=prod' })
  }
  if (env.MAIL_DRIVER === 'smtp') {
    for (const key of ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS'] as const) {
      if (!env[key]) ctx.addIssue({ code: 'custom', path: [key], message: 'Required when MAIL_DRIVER=smtp' })
    }
  }
  // Unified Login: all four Meta values or none. The verify token and Meta app secret alone don't count,
  // since Instagram Login uses the token and may set the secret for webhook signatures.
  const metaKeys = ['META_APP_ID', 'META_APP_SECRET', 'META_WEBHOOK_VERIFY_TOKEN', 'META_LOGIN_CONFIG_ID'] as const
  if ((env.META_APP_ID || env.META_LOGIN_CONFIG_ID) && !metaKeys.every((k) => env[k])) {
    for (const key of metaKeys) {
      if (!env[key]) ctx.addIssue({ code: 'custom', path: [key], message: 'Set all four Meta values or none' })
    }
  }
  // Instagram Login: the Instagram app id with its secret and the webhook verify token.
  if (env.INSTAGRAM_APP_ID) {
    for (const key of ['INSTAGRAM_APP_SECRET', 'META_WEBHOOK_VERIFY_TOKEN'] as const) {
      if (!env[key]) ctx.addIssue({ code: 'custom', path: [key], message: 'Required with INSTAGRAM_APP_ID (Instagram Login)' })
    }
  }
  if (env.INSTAGRAM_LOGIN === 'instagram' && !env.INSTAGRAM_APP_ID) {
    ctx.addIssue({ code: 'custom', path: ['INSTAGRAM_APP_ID'], message: 'Required when INSTAGRAM_LOGIN=instagram' })
  }
  if (Boolean(env.GOOGLE_CLIENT_ID) !== Boolean(env.GOOGLE_CLIENT_SECRET)) {
    const missing = env.GOOGLE_CLIENT_ID ? 'GOOGLE_CLIENT_SECRET' : 'GOOGLE_CLIENT_ID'
    ctx.addIssue({ code: 'custom', path: [missing], message: 'Set both Google values or neither' })
  }
})

export type Env = z.output<typeof envSchema>

/** Thrown at startup. The message names invalid variables and reasons, never their values. */
export class EnvError extends Error {
  constructor(readonly problems: string[]) {
    super(`Invalid environment: ${problems.join(', ')}`)
    this.name = 'EnvError'
  }
}

export function loadEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source)
  if (result.success) return result.data
  const problems = result.error.issues.map((issue) => {
    const key = issue.path.map(String).join('.') || '(root)'
    // Zod omits `input` from issues, so look at the source: absent → "Required"; otherwise Zod's message,
    // which never contains the value. Cross-field rules (custom issues) carry their own message.
    const absent = source[String(issue.path[0] ?? '')] === undefined
    const reason = absent && issue.code !== 'custom' ? 'Required' : issue.message
    return `${key} (${reason})`
  })
  throw new EnvError(problems)
}
