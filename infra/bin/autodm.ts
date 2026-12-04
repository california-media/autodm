import { App } from 'aws-cdk-lib'
import { ApiStack } from '../lib/api-stack.ts'

function required(name: string): string {
  const value = process.env[name]
  if (!value) throw new Error(`${name} must be set (see docs/deployment.md)`)
  return value
}

const stage = required('STAGE')
if (stage !== 'dev' && stage !== 'prod') throw new Error('STAGE must be "dev" or "prod"')

const originVerifySecret = required('ORIGIN_VERIFY_SECRET')
if (originVerifySecret.length < 32) throw new Error('ORIGIN_VERIFY_SECRET must be at least 32 characters')

const optional = (name: string) => process.env[name] || undefined
const cookieDomain = optional('COOKIE_DOMAIN')
const domainName = optional('API_DOMAIN_NAME')
const certificateArn = optional('API_CERTIFICATE_ARN')
const instagramAppId = optional('INSTAGRAM_APP_ID')
const instagramLogin = optional('INSTAGRAM_LOGIN') ?? 'unified'
if (instagramLogin !== 'unified' && instagramLogin !== 'instagram') throw new Error('INSTAGRAM_LOGIN must be "unified" or "instagram"')

const app = new App()
new ApiStack(app, `AutoDm-${stage}-Api`, {
  env: { account: process.env.CDK_DEFAULT_ACCOUNT, region: process.env.CDK_DEFAULT_REGION },
  stage,
  appOrigin: required('APP_ORIGIN'),
  apiOrigin: required('API_ORIGIN'),
  originVerifySecret,
  enableSpikeRoutes: process.env.ENABLE_SPIKE_ROUTES === 'true',
  mailFrom: required('MAIL_FROM'),
  smtpHost: required('SMTP_HOST'),
  smtpUser: required('SMTP_USER'),
  ...(process.env.SMTP_PORT ? { smtpPort: Number(process.env.SMTP_PORT) } : {}),
  enableMockProvider: process.env.ENABLE_MOCK_PROVIDER === 'true',
  ...(cookieDomain ? { cookieDomain } : {}),
  ...(domainName ? { domainName } : {}),
  ...(certificateArn ? { certificateArn } : {}),
  ...(instagramAppId ? { instagramAppId } : {}),
  instagramLogin,
})
