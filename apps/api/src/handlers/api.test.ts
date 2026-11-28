import { loadEnv } from '@autodm/core/env'
import { createLogger } from '@autodm/core/log'
import { InlineQueue } from '@autodm/core/queue'
import type { LambdaEvent } from 'hono/aws-lambda'
import { describe, expect, it } from 'vitest'
import { createApp } from '../http/app.ts'
import { createHttpHandler } from './api.ts'

const SECRET = 'v'.repeat(32)
const logger = createLogger({ level: 'fatal' })

function event(headers: Record<string, string>): LambdaEvent {
  return {
    version: '2.0',
    routeKey: '$default',
    rawPath: '/v1/health',
    rawQueryString: '',
    body: null,
    headers: { host: 'abc.lambda-url.us-east-1.on.aws', ...headers },
    requestContext: {
      accountId: 'anonymous',
      apiId: 'abc',
      authentication: null,
      authorizer: {},
      domainName: 'abc.lambda-url.us-east-1.on.aws',
      domainPrefix: 'abc',
      http: { method: 'GET', path: '/v1/health', protocol: 'HTTP/1.1', sourceIp: '1.2.3.4', userAgent: 'test' },
      requestId: 'req-1',
      routeKey: '$default',
      stage: '$default',
      time: '28/Nov/2026:00:00:00 +0000',
      timeEpoch: 0,
    },
    isBase64Encoded: false,
  }
}

const handler = createHttpHandler(async () =>
  createApp({
    env: loadEnv({
      STAGE: 'dev',
      APP_ORIGIN: 'https://app.x.test',
      API_ORIGIN: 'https://api.x.test',
      MONGODB_URI: 'mongodb://unused',
      ORIGIN_VERIFY_SECRET: SECRET,
      MAIL_DRIVER: 'smtp',
      SMTP_HOST: 'smtp.example.test',
      SMTP_USER: 'u',
      SMTP_PASS: 'p',
      BETTER_AUTH_SECRET: 'b'.repeat(32),
      TOKEN_ENCRYPTION_KEYS: `k1:${Buffer.alloc(32, 7).toString('base64')}`,
    }),
    logger,
    data: {
      forOrg: () => {
        throw new Error('health must not touch the database')
      },
      system: () => {
        throw new Error('health must not touch the database')
      },
      db: async () => {
        throw new Error('health must not touch the database')
      },
    },
    queue: new InlineQueue(() => ({}), { logger }),
    // Health never reaches Better Auth; a stub keeps this a pure adapter test.
    auth: {} as never,
  }),
)

describe('Lambda HTTP handler', () => {
  it('serves health through CloudFront (with the origin secret)', async () => {
    const res = await handler(event({ 'x-origin-verify': SECRET }))
    expect(res.statusCode).toBe(200)
    expect(JSON.parse(res.body ?? '{}')).toMatchObject({ status: 'ok' })
  })

  it('rejects direct Function URL calls', async () => {
    const res = await handler(event({}))
    expect(res.statusCode).toBe(403)
  })
})
