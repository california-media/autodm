import { describe, expect, it, vi } from 'vitest'
import { applyParams, deployCommand, maskValue, nextSteps, parseDotenv, parseStage, validateGoLive } from './params.ts'
import type { SsmParam } from './params.ts'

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
  META_LOGIN_CONFIG_ID: '987654321',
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

  it('needs the Unified Login configuration id', () => {
    const { META_LOGIN_CONFIG_ID: _omit, ...missing } = good
    expect(validateGoLive(missing, 'prod').errors.join('\n')).toMatch(/META_LOGIN_CONFIG_ID/)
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
    const puts = (send.mock.calls as unknown as [{ constructor: { name: string }; input: Record<string, unknown> }][])
      .map(([command]) => command)
      .filter((command) => command.constructor.name === 'PutParameterCommand')
    expect(puts).toHaveLength(params.length)
    expect(puts[0]?.input).toMatchObject({ Overwrite: true })
  })

  it('prints the deploy command with the non-secret values filled in', () => {
    const cmd = deployCommand(good, 'prod')
    expect(cmd).toContain('STAGE=prod')
    expect(cmd).toContain('APP_ORIGIN=https://app.maya.test')
    expect(cmd).toContain('META_APP_ID=1234567890')
    expect(cmd).not.toContain('meta-secret-value')
    expect(cmd).toContain('npx cdk deploy')
  })

  describe('Instagram Login settings (2026-12-04)', () => {
    const withInstagram = { ...good, INSTAGRAM_APP_ID: '5550001112', INSTAGRAM_APP_SECRET: 'ig-secret-value', INSTAGRAM_LOGIN: 'instagram' }

    it('stores the Instagram app id and secret in SSM (like META_APP_ID), but not the login choice', () => {
      const result = validateGoLive(withInstagram, 'prod')
      expect(result.errors).toEqual([])
      const secret = result.params.find((p) => p.name === '/autodm/prod/INSTAGRAM_APP_SECRET')
      expect(secret).toMatchObject({ value: 'ig-secret-value', secure: true })
      // In SSM, a later `cdk deploy` from a shell without it can't drop it.
      expect(result.params.find((p) => p.name === '/autodm/prod/INSTAGRAM_APP_ID')).toMatchObject({ value: '5550001112' })
      expect(result.params.map((p) => p.name)).not.toContain('/autodm/prod/INSTAGRAM_LOGIN')
    })

    it('passes only the login choice to cdk deploy, never the Instagram app id or secret', () => {
      const cmd = deployCommand(withInstagram, 'prod')
      expect(cmd).toContain('INSTAGRAM_LOGIN=instagram')
      expect(cmd).not.toContain('INSTAGRAM_APP_ID')
      expect(cmd).not.toContain('ig-secret-value')
      expect(cmd).not.toContain('INSTAGRAM_APP_SECRET')
    })

    it('leaves the login choice out of the deploy command when unset (the stack then uses unified)', () => {
      const cmd = deployCommand(good, 'prod')
      expect(cmd).not.toContain('INSTAGRAM_')
    })

    it('refuses Instagram Login without its app id or secret', () => {
      const { INSTAGRAM_APP_ID: _id, ...noId } = withInstagram
      expect(validateGoLive(noId, 'prod').errors.join('\n')).toMatch(/INSTAGRAM_APP_ID/)
      const { INSTAGRAM_APP_SECRET: _secret, ...noSecret } = withInstagram
      expect(validateGoLive(noSecret, 'prod').errors.join('\n')).toMatch(/INSTAGRAM_APP_SECRET/)
      expect(validateGoLive({ ...good, INSTAGRAM_LOGIN: 'facebook' }, 'prod').errors.join('\n')).toMatch(/INSTAGRAM_LOGIN/)
    })

    it('masks the Instagram app secret', () => {
      expect(maskValue('INSTAGRAM_APP_SECRET', 'ig-secret-value')).toBe('ig-•••••')
    })
  })

  it('only accepts dev or prod as the stage (go-live final review I4)', () => {
    expect(parseStage('prod')).toBe('prod')
    expect(parseStage('dev')).toBe('dev')
    expect(() => parseStage('Prod')).toThrow(/dev or prod/)
    expect(() => parseStage('staging')).toThrow(/dev or prod/)
  })

  describe('protecting production secrets (go-live final review I4)', () => {
    const OLD_KEY = `k1:${Buffer.alloc(32, 1).toString('base64')}`
    const NEW_KEY = `k2:${Buffer.alloc(32, 2).toString('base64')}`
    const ssm = (existing: Record<string, string>) => {
      const puts: string[] = []
      const send = vi.fn(async (command: { constructor: { name: string }; input: { Name: string } }) => {
        if (command.constructor.name === 'GetParameterCommand') {
          const value = existing[command.input.Name]
          if (value === undefined) throw Object.assign(new Error('not found'), { name: 'ParameterNotFound' })
          return { Parameter: { Value: value } }
        }
        puts.push(command.input.Name)
        return {}
      })
      return { client: { send }, puts }
    }
    const param = (name: string, value: string): SsmParam => ({ name: `/autodm/prod/${name}`, value, secure: true })

    it('refuses to replace the encryption keys unless the old key is kept', async () => {
      const { client, puts } = ssm({ '/autodm/prod/TOKEN_ENCRYPTION_KEYS': OLD_KEY })
      await expect(applyParams(client as never, [param('TOKEN_ENCRYPTION_KEYS', NEW_KEY)])).rejects.toThrow(/TOKEN_ENCRYPTION_KEYS/)
      expect(puts).toEqual([])
    })

    it('allows a rotation that keeps the old key after the new one', async () => {
      const { client, puts } = ssm({ '/autodm/prod/TOKEN_ENCRYPTION_KEYS': OLD_KEY })
      await applyParams(client as never, [param('TOKEN_ENCRYPTION_KEYS', `${NEW_KEY},${OLD_KEY}`)])
      expect(puts).toEqual(['/autodm/prod/TOKEN_ENCRYPTION_KEYS'])
    })

    it('refuses to replace the sign-in secret unless told to', async () => {
      const { client } = ssm({ '/autodm/prod/BETTER_AUTH_SECRET': 'a'.repeat(44) })
      await expect(applyParams(client as never, [param('BETTER_AUTH_SECRET', 'b'.repeat(44))])).rejects.toThrow(/BETTER_AUTH_SECRET/)
      await applyParams(client as never, [param('BETTER_AUTH_SECRET', 'b'.repeat(44))], { replaceSecrets: true })
    })

    it('writes them freely the first time', async () => {
      const { client, puts } = ssm({})
      await applyParams(client as never, [param('TOKEN_ENCRYPTION_KEYS', NEW_KEY), param('BETTER_AUTH_SECRET', 'c'.repeat(44))])
      expect(puts).toHaveLength(2)
    })
  })

  it('lists the steps after deploying, including the database indexes and the api DNS record (go-live final review I3)', () => {
    const steps = nextSteps('prod', '.env.production').join('\n')
    expect(steps).toContain('npm run golive:indexes -- --stage prod --file .env.production')
    expect(steps).toMatch(/CNAME/)
    expect(steps).toContain('npm run golive:check')
  })
})
