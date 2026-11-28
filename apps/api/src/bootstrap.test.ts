import type { GetParametersByPathCommand, GetParametersByPathCommandOutput } from '@aws-sdk/client-ssm'
import { describe, expect, it } from 'vitest'
import { loadLambdaEnv } from './bootstrap.ts'

const SECRET = 's'.repeat(32)
const base = {
  APP_ORIGIN: 'https://app.x.test',
  API_ORIGIN: 'https://api.x.test',
  STAGE: 'dev',
  ORIGIN_VERIFY_SECRET: SECRET,
  MONGODB_URI: 'mongodb://from-base',
  MAIL_DRIVER: 'smtp',
  SMTP_HOST: 'smtp.example.test',
  SMTP_USER: 'u',
  SMTP_PASS: 'p',
  BETTER_AUTH_SECRET: 'b'.repeat(32),
  TOKEN_ENCRYPTION_KEYS: `k1:${Buffer.alloc(32, 7).toString('base64')}`,
}

function fakeSsm(pages: GetParametersByPathCommandOutput[]) {
  const calls: GetParametersByPathCommand[] = []
  return {
    calls,
    ssm: {
      async send(cmd: GetParametersByPathCommand) {
        calls.push(cmd)
        const page = pages[calls.length - 1]
        if (!page) throw new Error('unexpected extra page request')
        return page
      },
    },
  }
}

const page = (params: Record<string, string>, NextToken?: string): GetParametersByPathCommandOutput => ({
  $metadata: {},
  Parameters: Object.entries(params).map(([Name, Value]) => ({ Name, Value })),
  ...(NextToken ? { NextToken } : {}),
})

describe('loadLambdaEnv', () => {
  it('merges SSM parameters over the base env, following pagination', async () => {
    const { ssm, calls } = fakeSsm([
      page({ '/autodm/dev/MONGODB_URI': 'mongodb+srv://from-ssm' }, 'p2'),
      page({ '/autodm/dev/MONGODB_DB': 'autodm_dev' }),
    ])
    const env = await loadLambdaEnv({ base, prefix: '/autodm/dev/', ssm })
    expect(env.MONGODB_URI).toBe('mongodb+srv://from-ssm')
    expect(env.MONGODB_DB).toBe('autodm_dev')
    expect(calls.map((c) => c.input.NextToken)).toEqual([undefined, 'p2'])
    expect(calls[0]?.input).toMatchObject({ Path: '/autodm/dev', WithDecryption: true })
  })

  it('skips SSM entirely without a prefix', async () => {
    const { ssm, calls } = fakeSsm([])
    expect((await loadLambdaEnv({ base, ssm })).MONGODB_URI).toBe('mongodb://from-base')
    expect(calls).toHaveLength(0)
  })

  it('still validates the merged env', async () => {
    const { ssm } = fakeSsm([page({ '/autodm/dev/MONGODB_URI': 'postgres://nope' })])
    await expect(loadLambdaEnv({ base, prefix: '/autodm/dev/', ssm })).rejects.toThrow(/MONGODB_URI/)
  })
})
