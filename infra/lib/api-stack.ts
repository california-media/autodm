import { fileURLToPath } from 'node:url'
import { CfnOutput, Duration, Stack } from 'aws-cdk-lib'
import type { StackProps } from 'aws-cdk-lib'
import * as acm from 'aws-cdk-lib/aws-certificatemanager'
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront'
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins'
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch'
import * as events from 'aws-cdk-lib/aws-events'
import * as targets from 'aws-cdk-lib/aws-events-targets'
import * as iam from 'aws-cdk-lib/aws-iam'
import * as lambda from 'aws-cdk-lib/aws-lambda'
import { SqsEventSource } from 'aws-cdk-lib/aws-lambda-event-sources'
import * as nodejs from 'aws-cdk-lib/aws-lambda-nodejs'
import * as logs from 'aws-cdk-lib/aws-logs'
import * as sqs from 'aws-cdk-lib/aws-sqs'
import type { Construct } from 'constructs'

export interface ApiStackProps extends StackProps {
  stage: 'dev' | 'prod'
  appOrigin: string
  apiOrigin: string
  cookieDomain?: string
  /** Shared secret CloudFront adds as `x-origin-verify`; the API rejects requests without it. */
  originVerifySecret: string
  /** Custom domain (e.g. api.example.com); needs an ACM certificate in us-east-1. */
  domainName?: string
  certificateArn?: string
  enableSpikeRoutes: boolean
  /** Sender shown on AutoDM emails, e.g. "AutoDM <no-reply@example.com>". */
  mailFrom: string
  smtpHost: string
  smtpUser: string
  smtpPort?: number
  /** Practice Instagram account; refused by env validation when stage is prod. */
  enableMockProvider: boolean
  /** Instagram Login (no Facebook Page): the Instagram app ID. Its secret, INSTAGRAM_APP_SECRET, comes from SSM. */
  instagramAppId?: string
  /** Which login new Instagram connections use; default `unified`. Connected accounts keep working either way. */
  instagramLogin?: 'unified' | 'instagram'
}

const repoRoot = fileURLToPath(new URL('../../', import.meta.url))
const handlerEntry = (name: 'api' | 'worker' | 'cron') =>
  fileURLToPath(new URL(`../../apps/api/src/handlers/${name}.ts`, import.meta.url))

const WORKER_TIMEOUT = Duration.seconds(60)

export class ApiStack extends Stack {
  readonly queue: sqs.Queue
  readonly dlq: sqs.Queue
  readonly apiFunction: nodejs.NodejsFunction
  readonly workerFunction: nodejs.NodejsFunction
  readonly cronFunction: nodejs.NodejsFunction
  readonly distribution: cloudfront.Distribution

  constructor(scope: Construct, id: string, props: ApiStackProps) {
    super(scope, id, props)
    const { stage } = props
    const instagramLogin = props.instagramLogin ?? 'unified'
    // The API refuses to start with INSTAGRAM_LOGIN=instagram and no app id, so stop the deploy instead.
    if (instagramLogin === 'instagram' && !props.instagramAppId) {
      throw new Error('INSTAGRAM_LOGIN=instagram needs INSTAGRAM_APP_ID (see docs/deployment.md)')
    }

    this.dlq = new sqs.Queue(this, 'JobsDlq', {
      retentionPeriod: Duration.days(14),
      encryption: sqs.QueueEncryption.SQS_MANAGED,
      enforceSSL: true,
    })
    this.queue = new sqs.Queue(this, 'Jobs', {
      // AWS guidance: visibility timeout ≥ 6 × the consumer's timeout.
      visibilityTimeout: Duration.seconds(WORKER_TIMEOUT.toSeconds() * 6),
      // Keep in step with MAX_RECEIVE_COUNT in packages/core/src/queue/types.ts (last attempt gives up runs).
      deadLetterQueue: { queue: this.dlq, maxReceiveCount: 6 },
      encryption: sqs.QueueEncryption.SQS_MANAGED,
      enforceSSL: true,
    })

    const environment: Record<string, string> = {
      STAGE: stage,
      NODE_ENV: 'production',
      APP_ORIGIN: props.appOrigin,
      API_ORIGIN: props.apiOrigin,
      QUEUE_DRIVER: 'sqs',
      SQS_QUEUE_URL: this.queue.queueUrl,
      ORIGIN_VERIFY_SECRET: props.originVerifySecret,
      ENABLE_SPIKE_ROUTES: String(props.enableSpikeRoutes),
      SSM_PARAMETER_PREFIX: `/autodm/${stage}/`,
      NODE_OPTIONS: '--enable-source-maps',
      // Secrets (BETTER_AUTH_SECRET, TOKEN_ENCRYPTION_KEYS, SMTP_PASS, GOOGLE_*) come from SSM at cold start.
      MAIL_DRIVER: 'smtp',
      MAIL_FROM: props.mailFrom,
      SMTP_HOST: props.smtpHost,
      SMTP_PORT: String(props.smtpPort ?? 465),
      SMTP_USER: props.smtpUser,
      ENABLE_MOCK_PROVIDER: String(props.enableMockProvider),
      INSTAGRAM_LOGIN: instagramLogin,
    }
    // An empty COOKIE_DOMAIN would fail env validation at cold start, so omit it entirely when unset.
    if (props.cookieDomain) environment.COOKIE_DOMAIN = props.cookieDomain
    // Same for the Instagram app id.
    if (props.instagramAppId) environment.INSTAGRAM_APP_ID = props.instagramAppId

    const label = (name: 'api' | 'worker' | 'cron') => name.charAt(0).toUpperCase() + name.slice(1)
    const fn = (name: 'api' | 'worker' | 'cron', memorySize: number, timeout: Duration) =>
      new nodejs.NodejsFunction(this, `${label(name)}Function`, {
        // autodm-api / autodm-worker / autodm-cron (prod); autodm-dev-… for the dev stage.
        functionName: stage === 'prod' ? `autodm-${name}` : `autodm-${stage}-${name}`,
        entry: handlerEntry(name),
        handler: 'handler',
        runtime: lambda.Runtime.NODEJS_26_X,
        architecture: lambda.Architecture.ARM_64,
        memorySize,
        timeout,
        environment,
        projectRoot: repoRoot,
        depsLockFilePath: `${repoRoot}package-lock.json`,
        logGroup: new logs.LogGroup(this, `${label(name)}Logs`, {
          retention: logs.RetentionDays.ONE_MONTH,
        }),
        bundling: {
          format: nodejs.OutputFormat.ESM,
          target: 'node22',
          minify: true,
          sourceMap: true,
          mainFields: ['module', 'main'],
          externalModules: ['@aws-sdk/*'],
          banner: "import { createRequire } from 'module'; const require = createRequire(import.meta.url);",
        },
      })

    this.apiFunction = fn('api', 512, Duration.seconds(29))
    this.workerFunction = fn('worker', 1024, WORKER_TIMEOUT)
    this.cronFunction = fn('cron', 512, Duration.minutes(5))
    new events.Rule(this, 'DailyMaintenance', {
      description: 'Daily maintenance: renew platform access keys before they expire',
      schedule: events.Schedule.rate(Duration.days(1)),
      targets: [new targets.LambdaFunction(this.cronFunction)],
    })
    // Every minute: look for new comments, in case Meta's comment notifications don't arrive
    // (before App Review) or are missed. Already-seen comments are skipped.
    new events.Rule(this, 'CommentCheck', {
      description: 'Every minute: look for new comments on accounts with an automation on',
      schedule: events.Schedule.rate(Duration.minutes(1)),
      targets: [new targets.LambdaFunction(this.cronFunction, { event: events.RuleTargetInput.fromObject({ task: 'comments' }) })],
    })

    const readOwnParameters = new iam.PolicyStatement({
      actions: ['ssm:GetParametersByPath'],
      resources: [
        this.formatArn({ service: 'ssm', resource: 'parameter', resourceName: `autodm/${stage}` }),
        this.formatArn({ service: 'ssm', resource: 'parameter', resourceName: `autodm/${stage}/*` }),
      ],
    })
    this.apiFunction.addToRolePolicy(readOwnParameters)
    this.workerFunction.addToRolePolicy(readOwnParameters)
    this.cronFunction.addToRolePolicy(readOwnParameters)
    this.queue.grantSendMessages(this.apiFunction)
    // Automation runs chain their next step (and rate-limit waits) through the queue.
    this.queue.grantSendMessages(this.workerFunction)
    // The comment check queues each new comment for the worker.
    this.queue.grantSendMessages(this.cronFunction)

    this.workerFunction.addEventSource(
      new SqsEventSource(this.queue, { batchSize: 10, maxConcurrency: 10, reportBatchItemFailures: true }),
    )

    const functionUrl = this.apiFunction.addFunctionUrl({
      authType: lambda.FunctionUrlAuthType.NONE,
      invokeMode: lambda.InvokeMode.BUFFERED,
    })

    const customDomain =
      props.domainName && props.certificateArn
        ? {
            domainNames: [props.domainName],
            certificate: acm.Certificate.fromCertificateArn(this, 'ApiCertificate', props.certificateArn),
          }
        : {}

    this.distribution = new cloudfront.Distribution(this, 'ApiDistribution', {
      comment: `AutoDM API (${stage})`,
      priceClass: cloudfront.PriceClass.PRICE_CLASS_200,
      httpVersion: cloudfront.HttpVersion.HTTP2_AND_3,
      defaultBehavior: {
        origin: new origins.FunctionUrlOrigin(functionUrl, {
          customHeaders: { 'x-origin-verify': props.originVerifySecret },
        }),
        allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
        cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
        originRequestPolicy: cloudfront.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.HTTPS_ONLY,
        responseHeadersPolicy: cloudfront.ResponseHeadersPolicy.SECURITY_HEADERS,
      },
      ...customDomain,
    })

    new cloudwatch.Alarm(this, 'DlqNotEmpty', {
      alarmDescription: 'Jobs failed permanently and landed in the dead-letter queue',
      metric: this.dlq.metricApproximateNumberOfMessagesVisible({ period: Duration.minutes(5), statistic: 'Maximum' }),
      threshold: 0,
      evaluationPeriods: 1,
      comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_THRESHOLD,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    })

    new CfnOutput(this, 'ApiDistributionDomain', { value: this.distribution.distributionDomainName })
    new CfnOutput(this, 'ApiFunctionUrl', { value: functionUrl.url })
    new CfnOutput(this, 'JobsQueueUrl', { value: this.queue.queueUrl })
    new CfnOutput(this, 'JobsDlqUrl', { value: this.dlq.queueUrl })
  }
}
