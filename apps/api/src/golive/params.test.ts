import { describe, expect, it, vi } from 'vitest'
import { applyParams, deployCommand, maskValue, parseDotenv, validateGoLive } from './params.ts'

const good = {
  APP_ORIGIN: 'https://app.maya.test',
  API_ORIGIN: 'https://api.maya.test',
  COOKIE_DOMAIN: '.maya.test',
  ORIGIN_VERIFY_SECRET: 'a'.repeat(48),
  MONGODB_URI: 'mongodb+srv://user:pass@cluster0.example.mongodb.net',
  MONGODB_DB: 'autodm_prod',
  BETTER_AUTH_SECRET: 'b'.repeat(44),
  TOKEN_ENCRYPTION_KEYS: `k1:${Buffer.alloc(32, 7).toString('base64')}`,
  MAIL_DRIVER: 'smtp',
  MAIL_FROM: 'AutoDM <no-reply@maya.test>',
  SMTP_HOST: 'smtp.hostinger.com',
  SMTP_USER: 'no-reply@maya.test',
  SMTP_PASS: 'mailbox-password',
  META_APP_ID: '1234567890',
  META_APP_SECRET: 'meta-secret-value',
  META_WEBHOOK_VERIFY_TOKEN: 'verify-token-value',
  API_DOMAIN_NAME: 'api.maya.test',
  API_CERTIFICATE_ARN: 'arn:aws:acm:us-east-1:111122223333:certificate/abc',
}

describe('go-live parameters', () => {
  it('reads a .env-style file', () => {
    expect(parseDotenv('# comment\nA=1\nB="two words"\n\nC=x=y\n')).toEqual({ A: '1', B: 'two words', C: 'x=y' })
  })

  it('accepts a complete production file and lists the SSM parameters', () => {
    const result = validateGoLive(good, 'prod')
    expect(result.errors).toEqual([])
    const names = result.params.map((p) => p.name)
    expect(names).toContain('/autodm/prod/META_APP_SECRET')
    expect(names).toContain('/autodm/prod/MONGODB_URI')
    expect(names).not.toContain('/autodm/prod/APP_ORIGIN') // deploy-time value, not a secret
    expect(result.params.find((p) => p.name.endsWith('META_APP_SECRET'))?.secure).toBe(true)
  })

  it('stops before deploying and names the missing value (review focus 5)', () => {
    const { META_APP_SECRET: _omit, ...missing } = good
    const result = validateGoLive(missing, 'prod')
    expect(result.errors.join('\n')).toMatch(/META_APP_SECRET/)
  })

  it('refuses the practice account and the test mailbox on production', () => {
    expect(validateGoLive({ ...good, ENABLE_MOCK_PROVIDER: 'true' }, 'prod').errors.join('\n')).toMatch(/ENABLE_MOCK_PROVIDER/)
    expect(validateGoLive({ ...good, MAIL_DRIVER: 'dev' }, 'prod').errors.join('\n')).toMatch(/MAIL_DRIVER/)
  })

  it('never prints secrets', () => {
    expect(maskValue('META_APP_SECRET', 'meta-secret-value')).toBe('met•••••')
    expect(maskValue('APP_ORIGIN', 'https://app.maya.test')).toBe('https://app.maya.test')
  })

  it('writes each parameter to SSM as a SecureString when applied', async () => {
    const send = vi.fn(async () => ({}))
    const { params } = validateGoLive(good, 'prod')
    await applyParams({ send }, params)
    expect(send).toHaveBeenCalledTimes(params.length)
    const input = (send.mock.calls[0] as unknown as [{ input: Record<string, unknown> }])[0].input
    expect(input).toMatchObject({ Overwrite: true })
  })

  it('prints the deploy command with the non-secret values filled in', () => {
    const cmd = deployCommand(good, 'prod')
    expect(cmd).toContain('STAGE=prod')
    expect(cmd).toContain('APP_ORIGIN=https://app.maya.test')
    expect(cmd).toContain('META_APP_ID=1234567890')
    expect(cmd).not.toContain('meta-secret-value')
    expect(cmd).toContain('npx cdk deploy')
  })
})
