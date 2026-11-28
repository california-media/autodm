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
  SQS_QUEUE_URL: z.url().optional(),
  ORIGIN_VERIFY_SECRET: z.string().min(32, 'Must be at least 32 characters').optional(),
  ENABLE_SPIKE_ROUTES: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
}

export const envSchema = z.object(envShape).superRefine((env, ctx) => {
  if (env.QUEUE_DRIVER === 'sqs' && !env.SQS_QUEUE_URL) {
    ctx.addIssue({ code: 'custom', path: ['SQS_QUEUE_URL'], message: 'Required when QUEUE_DRIVER=sqs' })
  }
  if (env.STAGE !== 'local' && !env.ORIGIN_VERIFY_SECRET) {
    ctx.addIssue({ code: 'custom', path: ['ORIGIN_VERIFY_SECRET'], message: 'Required when STAGE is not local' })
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
