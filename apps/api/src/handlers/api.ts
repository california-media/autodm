import { SQSClient } from '@aws-sdk/client-sqs'
import { SSMClient } from '@aws-sdk/client-ssm'
import { getDb } from '@autodm/core/db'
import { createLogger } from '@autodm/core/log'
import { SqsQueue } from '@autodm/core/queue/sqs'
import type { Hono } from 'hono'
import { handle } from 'hono/aws-lambda'
import type { LambdaContext, LambdaEvent } from 'hono/aws-lambda'
import { loadLambdaEnv, memoizeAsync } from '../bootstrap.ts'
import { createApp } from '../http/app.ts'
import type { AppEnv } from '../http/app.ts'

/** Adapts the Hono app to a Lambda Function URL (payload v2) behind CloudFront. */
export function createHttpHandler(getApp: () => Promise<Hono<AppEnv>>) {
  const getLambdaHandler = memoizeAsync(async () => handle(await getApp()))
  // Hono's LambdaEvent mirrors the Function URL (API Gateway v2-format) payload.
  return async (event: LambdaEvent, context?: LambdaContext) => (await getLambdaHandler())(event, context)
}

const getApp = memoizeAsync(async () => {
  const env = await loadLambdaEnv({
    base: process.env,
    prefix: process.env.SSM_PARAMETER_PREFIX,
    ssm: new SSMClient({}),
  })
  if (!env.SQS_QUEUE_URL) throw new Error('SQS_QUEUE_URL must be set for the Lambda API')
  const logger = createLogger({ level: env.LOG_LEVEL, bindings: { service: 'api', stage: env.STAGE } })
  const queue = new SqsQueue({ client: new SQSClient({}), queueUrl: env.SQS_QUEUE_URL })
  return createApp({ env, logger, queue, getDb: () => getDb(env) })
})

export const handler = createHttpHandler(getApp)
