import { App } from 'aws-cdk-lib'
import { Match, Template } from 'aws-cdk-lib/assertions'
import { describe, expect, it } from 'vitest'
import { ApiStack } from '../lib/api-stack.ts'
import type { ApiStackProps } from '../lib/api-stack.ts'

const SECRET = 'o'.repeat(40)

function synth(overrides: Partial<ApiStackProps> = {}): Template {
  // Skip esbuild bundling in unit tests; `cdk synth` exercises it for real.
  const app = new App({ context: { 'aws:cdk:bundling-stacks': [] } })
  const stack = new ApiStack(app, 'Test', {
    env: { account: '123456789012', region: 'eu-central-1' },
    stage: 'dev',
    appOrigin: 'https://app.example.test',
    apiOrigin: 'https://api.example.test',
    originVerifySecret: SECRET,
    enableSpikeRoutes: true,
    mailFrom: 'AutoDM <no-reply@example.test>',
    smtpHost: 'smtp.example.test',
    smtpUser: 'no-reply@example.test',
    enableMockProvider: false,
    ...overrides,
  })
  return Template.fromStack(stack)
}

describe('ApiStack', () => {
  const t = synth()

  it('has a queue with a dead-letter queue after 6 receives and 360s visibility', () => {
    t.hasResourceProperties('AWS::SQS::Queue', {
      VisibilityTimeout: 360,
      RedrivePolicy: Match.objectLike({ maxReceiveCount: 6 }),
      SqsManagedSseEnabled: true,
    })
    t.hasResourceProperties('AWS::SQS::Queue', { MessageRetentionPeriod: 14 * 24 * 3600 })
  })

  it('feeds the worker in batches of 10 with capped concurrency and partial failures', () => {
    t.hasResourceProperties('AWS::Lambda::EventSourceMapping', {
      BatchSize: 10,
      ScalingConfig: { MaximumConcurrency: 10 },
      FunctionResponseTypes: ['ReportBatchItemFailures'],
    })
  })

  it('lets the worker queue follow-up automation steps', () => {
    const policies = t.findResources('AWS::IAM::Policy')
    const workerSends = Object.values(policies).some(
      (p) =>
        JSON.stringify(p.Properties.Roles).includes('WorkerFunction') &&
        JSON.stringify(p.Properties.PolicyDocument).includes('sqs:SendMessage'),
    )
    expect(workerSends).toBe(true)
  })

  it('runs every app Lambda on arm64 with the newest Node runtime and month-long logs', () => {
    const fns = t.findResources('AWS::Lambda::Function', {
      Properties: { Handler: Match.stringLikeRegexp('handler$') },
    })
    expect(Object.keys(fns)).toHaveLength(3)
    for (const fn of Object.values(fns)) {
      expect(fn.Properties.Architectures).toEqual(['arm64'])
      expect(fn.Properties.Runtime).toBe('nodejs26.x')
    }
    t.hasResourceProperties('AWS::Logs::LogGroup', { RetentionInDays: 30 })
  })

  it('configures the Lambdas from env vars and SSM, never with an empty COOKIE_DOMAIN', () => {
    t.hasResourceProperties('AWS::Lambda::Function', {
      Environment: {
        Variables: Match.objectLike({
          STAGE: 'dev',
          NODE_ENV: 'production',
          QUEUE_DRIVER: 'sqs',
          ORIGIN_VERIFY_SECRET: SECRET,
          ENABLE_SPIKE_ROUTES: 'true',
          SSM_PARAMETER_PREFIX: '/autodm/dev/',
          COOKIE_DOMAIN: Match.absent(),
        }),
      },
    })
  })

  it('sends real email and keeps secrets out of the template (they come from SSM)', () => {
    t.hasResourceProperties('AWS::Lambda::Function', {
      Environment: {
        Variables: Match.objectLike({
          MAIL_DRIVER: 'smtp',
          MAIL_FROM: 'AutoDM <no-reply@example.test>',
          SMTP_HOST: 'smtp.example.test',
          SMTP_PORT: '465',
          SMTP_USER: 'no-reply@example.test',
          ENABLE_MOCK_PROVIDER: 'false',
        }),
      },
    })
    expect(JSON.stringify(t.toJSON())).not.toMatch(/BETTER_AUTH_SECRET|TOKEN_ENCRYPTION_KEYS|SMTP_PASS|GOOGLE_CLIENT_SECRET|APP_SECRET/)
  })

  it('uses Unified Login for new connections unless told otherwise, with no Instagram app id (2026-12-04)', () => {
    t.hasResourceProperties('AWS::Lambda::Function', {
      Environment: { Variables: Match.objectLike({ INSTAGRAM_LOGIN: 'unified', INSTAGRAM_APP_ID: Match.absent() }) },
    })
  })

  it('passes the Instagram app id and the login choice to every Lambda (2026-12-04)', () => {
    const withInstagram = synth({ instagramAppId: '5550001112', instagramLogin: 'instagram' })
    const fns = withInstagram.findResources('AWS::Lambda::Function', { Properties: { Handler: Match.stringLikeRegexp('handler$') } })
    expect(Object.keys(fns)).toHaveLength(3)
    for (const fn of Object.values(fns)) {
      expect(fn.Properties.Environment.Variables).toMatchObject({ INSTAGRAM_APP_ID: '5550001112', INSTAGRAM_LOGIN: 'instagram' })
    }
    expect(JSON.stringify(withInstagram.toJSON())).not.toMatch(/INSTAGRAM_APP_SECRET/)
  })

  it('refuses Instagram Login without the Instagram app id, which would stop the API from starting (2026-12-04)', () => {
    expect(() => synth({ instagramLogin: 'instagram' })).toThrow(/INSTAGRAM_APP_ID/)
  })

  it('lets the Lambdas read only their own SSM path', () => {
    t.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: 'ssm:GetParametersByPath',
            Resource: Match.arrayWith([
              Match.objectLike({
                'Fn::Join': Match.arrayWith([Match.arrayWith([Match.stringLikeRegexp(':parameter/autodm/dev$')])]),
              }),
            ]),
          }),
        ]),
      },
    })
  })

  it('exposes the API only through CloudFront with the origin-verify header', () => {
    t.hasResourceProperties('AWS::Lambda::Url', { AuthType: 'NONE', InvokeMode: 'BUFFERED' })
    t.hasResourceProperties('AWS::CloudFront::Distribution', {
      DistributionConfig: Match.objectLike({
        Origins: Match.arrayWith([
          Match.objectLike({
            OriginCustomHeaders: [{ HeaderName: 'x-origin-verify', HeaderValue: SECRET }],
          }),
        ]),
        DefaultCacheBehavior: Match.objectLike({ ViewerProtocolPolicy: 'https-only' }),
      }),
    })
    const dist = Object.values(t.findResources('AWS::CloudFront::Distribution'))[0]
    expect(dist?.Properties.DistributionConfig.DefaultCacheBehavior.AllowedMethods).toEqual(
      expect.arrayContaining(['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS']),
    )
  })

  it('alarms when anything lands in the dead-letter queue', () => {
    t.hasResourceProperties('AWS::CloudWatch::Alarm', {
      MetricName: 'ApproximateNumberOfMessagesVisible',
      Threshold: 0,
      ComparisonOperator: 'GreaterThanThreshold',
    })
  })

  it('runs a daily maintenance job (token renewal) on its own Lambda', () => {
    const fns = t.findResources('AWS::Lambda::Function', { Properties: { Handler: Match.stringLikeRegexp('handler$') } })
    expect(Object.keys(fns)).toHaveLength(3)
    t.hasResourceProperties('AWS::Events::Rule', { ScheduleExpression: 'rate(1 day)', State: 'ENABLED' })
  })

  it('checks for new comments every minute on the maintenance Lambda, which may queue the work (2026-12-01)', () => {
    t.hasResourceProperties('AWS::Events::Rule', {
      ScheduleExpression: 'rate(1 minute)',
      State: 'ENABLED',
      Targets: Match.arrayWith([Match.objectLike({ Input: JSON.stringify({ task: 'comments' }) })]),
    })
    t.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: { Statement: Match.arrayWith([Match.objectLike({ Action: Match.arrayWith(['sqs:SendMessage']) })]) },
      Roles: Match.arrayWith([{ Ref: Match.stringLikeRegexp('^CronFunctionServiceRole') }]),
    })
  })

  it('names the Lambdas autodm-… so they stand apart from other projects in the account (2026-12-04)', () => {
    const names = (tpl: Template) =>
      Object.values(tpl.findResources('AWS::Lambda::Function'))
        .map((f) => f.Properties.FunctionName as string | undefined)
        .filter(Boolean)
        .sort()
    expect(names(synth({ stage: 'prod' }))).toEqual(['autodm-api', 'autodm-cron', 'autodm-worker'])
    expect(names(t)).toEqual(['autodm-dev-api', 'autodm-dev-cron', 'autodm-dev-worker'])
  })

  it('never creates a VPC or NAT gateway (cost trap)', () => {
    expect(JSON.stringify(t.toJSON())).not.toMatch(/AWS::EC2::(NatGateway|VPC)/)
  })

  it('has no custom domain unless both domain and certificate are given', () => {
    const dist = Object.values(t.findResources('AWS::CloudFront::Distribution'))[0]
    expect(dist?.Properties.DistributionConfig.Aliases).toBeUndefined()

    const withDomain = synth({
      domainName: 'api.example.test',
      certificateArn: 'arn:aws:acm:us-east-1:123456789012:certificate/abc',
      cookieDomain: '.example.test',
    })
    withDomain.hasResourceProperties('AWS::CloudFront::Distribution', {
      DistributionConfig: Match.objectLike({ Aliases: ['api.example.test'] }),
    })
    withDomain.hasResourceProperties('AWS::Lambda::Function', {
      Environment: { Variables: Match.objectLike({ COOKIE_DOMAIN: '.example.test' }) },
    })
  })
})
