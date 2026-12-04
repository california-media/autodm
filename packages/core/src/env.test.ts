import { describe, expect, it } from 'vitest'
import { EnvError, loadEnv } from './env.ts'

const KEY = Buffer.alloc(32, 7).toString('base64')
const base = {
  APP_ORIGIN: 'http://localhost:5180',
  API_ORIGIN: 'http://localhost:8787',
  MONGODB_URI: 'mongodb://127.0.0.1:27018',
  BETTER_AUTH_SECRET: 'b'.repeat(32),
  TOKEN_ENCRYPTION_KEYS: `k1:${KEY}`,
}
const s32 = 'x'.repeat(32)
const smtp = { SMTP_HOST: 'smtp.example.test', SMTP_USER: 'u', SMTP_PASS: 'p' }

describe('loadEnv', () => {
  it('applies local defaults', () => {
    const env = loadEnv(base)
    expect(env.QUEUE_DRIVER).toBe('inline')
    expect(env.ENABLE_SPIKE_ROUTES).toBe(false)
    expect(env.STAGE).toBe('local')
    expect(env.MONGODB_DB).toBe('autodm')
    expect(env.LOG_LEVEL).toBe('info')
  })

  it('parses ENABLE_SPIKE_ROUTES "true" as a boolean', () => {
    expect(loadEnv({ ...base, ENABLE_SPIKE_ROUTES: 'true' }).ENABLE_SPIKE_ROUTES).toBe(true)
  })

  it('requires SQS_QUEUE_URL when the sqs driver is selected', () => {
    expect(() => loadEnv({ ...base, QUEUE_DRIVER: 'sqs' })).toThrow(/SQS_QUEUE_URL/)
    expect(loadEnv({ ...base, QUEUE_DRIVER: 'sqs', SQS_QUEUE_URL: 'https://sqs.test/q' }).QUEUE_DRIVER).toBe('sqs')
  })

  it('requires ORIGIN_VERIFY_SECRET outside local', () => {
    const deployed = { ...base, STAGE: 'dev', MAIL_DRIVER: 'smtp', ...smtp }
    expect(() => loadEnv(deployed)).toThrow(/ORIGIN_VERIFY_SECRET/)
    expect(() => loadEnv({ ...deployed, ORIGIN_VERIFY_SECRET: 'short' })).toThrow(/ORIGIN_VERIFY_SECRET/)
    expect(loadEnv({ ...deployed, ORIGIN_VERIFY_SECRET: 'x'.repeat(32) }).STAGE).toBe('dev')
  })

  it('requires COOKIE_DOMAIN to start with a dot', () => {
    expect(() => loadEnv({ ...base, COOKIE_DOMAIN: 'example.com' })).toThrow(/COOKIE_DOMAIN/)
    expect(loadEnv({ ...base, COOKIE_DOMAIN: '.example.com' }).COOKIE_DOMAIN).toBe('.example.com')
  })

  it('EnvError lists names but never values', () => {
    const bad = { ...base, MONGODB_URI: 'postgres://user:hunter2@x' }
    expect(() => loadEnv(bad)).toThrow(EnvError)
    try {
      loadEnv(bad)
    } catch (e) {
      expect(String(e)).toContain('MONGODB_URI')
      expect(String(e)).not.toContain('hunter2')
    }
  })

  it('gives the real reason for a set-but-invalid value (final review #2)', () => {
    const reasonFor = (overrides: Record<string, string>) => {
      try {
        loadEnv({ ...base, ...overrides })
      } catch (e) {
        return String(e)
      }
      return ''
    }
    expect(reasonFor({ MONGODB_URI: 'postgres://u:hunter2@x' })).toContain(
      'MONGODB_URI (Must start with mongodb:// or mongodb+srv://)',
    )
    expect(reasonFor({ STAGE: 'dev', MAIL_DRIVER: 'smtp', ...smtp, ORIGIN_VERIFY_SECRET: 'sixteen-chars-xx' })).toContain(
      'ORIGIN_VERIFY_SECRET (Must be at least 32 characters)',
    )
    expect(reasonFor({ COOKIE_DOMAIN: 'example.com' })).toContain('COOKIE_DOMAIN (Must start with ".")')
    expect(reasonFor({ QUEUE_DRIVER: 'sqs' })).toContain('SQS_QUEUE_URL (Required when QUEUE_DRIVER=sqs)')
    expect(reasonFor({ ENABLE_SPIKE_ROUTES: 'TRUE' })).not.toContain('ENABLE_SPIKE_ROUTES (Required)')
    expect(reasonFor({ APP_ORIGIN: '' })).not.toContain('APP_ORIGIN (Required)')
    const { APP_ORIGIN: _omit, ...withoutApp } = base
    expect(() => loadEnv(withoutApp)).toThrow('APP_ORIGIN (Required)')
    expect(reasonFor({ MONGODB_URI: 'postgres://u:hunter2@x' })).not.toContain('hunter2')
  })

  it('normalizes origins so a trailing slash still matches the browser Origin header (final review #4)', () => {
    const env = loadEnv({ ...base, APP_ORIGIN: 'https://app.example.com/', API_ORIGIN: 'https://api.example.com/v1' })
    expect(env.APP_ORIGIN).toBe('https://app.example.com')
    expect(env.API_ORIGIN).toBe('https://api.example.com')
    expect(() => loadEnv({ ...base, APP_ORIGIN: 'ftp://app.example.com' })).toThrow(/APP_ORIGIN/)
  })

  it('requires the auth secret and a valid encryption keyring', () => {
    const { BETTER_AUTH_SECRET: _a, ...noSecret } = base
    expect(() => loadEnv(noSecret)).toThrow('BETTER_AUTH_SECRET (Required)')
    expect(() => loadEnv({ ...base, TOKEN_ENCRYPTION_KEYS: 'k1:c2hvcnQ=' })).toThrow(/TOKEN_ENCRYPTION_KEYS/)
    expect(() => loadEnv({ ...base, TOKEN_ENCRYPTION_KEYS: 'no-colon' })).toThrow(/TOKEN_ENCRYPTION_KEYS/)
    expect(loadEnv({ ...base, TOKEN_ENCRYPTION_KEYS: `k2:${KEY},k1:${KEY}` }).TOKEN_ENCRYPTION_KEYS).toContain('k2:')
  })

  it('keeps dev-only features out of deployed stages', () => {
    expect(loadEnv(base).MAIL_DRIVER).toBe('dev')
    expect(() => loadEnv({ ...base, STAGE: 'dev', ORIGIN_VERIFY_SECRET: s32 })).toThrow(
      'MAIL_DRIVER (Only allowed when STAGE=local)',
    )
    expect(() =>
      loadEnv({ ...base, STAGE: 'prod', ORIGIN_VERIFY_SECRET: s32, MAIL_DRIVER: 'smtp', ...smtp, ENABLE_MOCK_PROVIDER: 'true' }),
    ).toThrow('ENABLE_MOCK_PROVIDER (Not allowed when STAGE=prod)')
    expect(
      loadEnv({ ...base, STAGE: 'dev', ORIGIN_VERIFY_SECRET: s32, MAIL_DRIVER: 'smtp', ...smtp, ENABLE_MOCK_PROVIDER: 'true' })
        .ENABLE_MOCK_PROVIDER,
    ).toBe(true)
  })

  it('refuses the local test inbox on any production server, even if STAGE was left unset (final review #9)', () => {
    expect(() => loadEnv({ ...base, NODE_ENV: 'production' })).toThrow('MAIL_DRIVER (Not allowed when NODE_ENV=production)')
    expect(loadEnv({ ...base, NODE_ENV: 'production', MAIL_DRIVER: 'smtp', ...smtp }).MAIL_DRIVER).toBe('smtp')
  })

  it('takes the Meta app settings all together or not at all', () => {
    expect(loadEnv(base).META_GRAPH_VERSION).toBe('v27.0')
    expect(() => loadEnv({ ...base, META_APP_ID: '1' })).toThrow(/META_APP_SECRET/)
    const meta = { META_APP_ID: '1', META_APP_SECRET: 's', META_WEBHOOK_VERIFY_TOKEN: 'v', META_LOGIN_CONFIG_ID: 'cfg' }
    expect(loadEnv({ ...base, ...meta }).META_APP_ID).toBe('1')
    // Unified Login needs the login configuration too (all four Meta values or none).
    expect(() => loadEnv({ ...base, META_APP_ID: '1', META_APP_SECRET: 's', META_WEBHOOK_VERIFY_TOKEN: 'v' })).toThrow(/META_LOGIN_CONFIG_ID/)
  })

  it('takes the Instagram Login settings together, and switches new connections to it only when it is set up', () => {
    const ig = { INSTAGRAM_APP_ID: 'ig-1', INSTAGRAM_APP_SECRET: 'ig-s', META_WEBHOOK_VERIFY_TOKEN: 'v' }
    expect(loadEnv({ ...base, ...ig }).INSTAGRAM_LOGIN).toBe('unified')
    expect(loadEnv({ ...base, ...ig, INSTAGRAM_LOGIN: 'instagram' }).INSTAGRAM_LOGIN).toBe('instagram')
    expect(() => loadEnv({ ...base, INSTAGRAM_APP_ID: 'ig-1', META_WEBHOOK_VERIFY_TOKEN: 'v' })).toThrow(/INSTAGRAM_APP_SECRET/)
    expect(() => loadEnv({ ...base, INSTAGRAM_APP_ID: 'ig-1', INSTAGRAM_APP_SECRET: 'ig-s' })).toThrow(/META_WEBHOOK_VERIFY_TOKEN/)
    expect(() => loadEnv({ ...base, INSTAGRAM_LOGIN: 'instagram' })).toThrow(/INSTAGRAM_APP_ID/)
    // Today's live setup: Unified Login plus the Instagram app secret for webhook signatures.
    const live = { META_APP_ID: '1', META_APP_SECRET: 's', META_WEBHOOK_VERIFY_TOKEN: 'v', META_LOGIN_CONFIG_ID: 'cfg', INSTAGRAM_APP_SECRET: 'ig-s' }
    expect(loadEnv({ ...base, ...live }).INSTAGRAM_LOGIN).toBe('unified')
  })

  it('requires SMTP settings for the smtp driver and Google credentials in pairs', () => {
    expect(() => loadEnv({ ...base, MAIL_DRIVER: 'smtp' })).toThrow(/SMTP_HOST/)
    expect(loadEnv({ ...base, MAIL_DRIVER: 'smtp', ...smtp }).SMTP_PORT).toBe(465)
    expect(() => loadEnv({ ...base, GOOGLE_CLIENT_ID: 'x' })).toThrow(/GOOGLE_CLIENT_SECRET/)
    expect(() => loadEnv({ ...base, GOOGLE_CLIENT_SECRET: 'x' })).toThrow(/GOOGLE_CLIENT_ID/)
  })

  it('reports every invalid key at once', () => {
    expect(() => loadEnv({})).toThrow(/APP_ORIGIN.*API_ORIGIN.*MONGODB_URI|MONGODB_URI.*APP_ORIGIN/s)
  })
})
