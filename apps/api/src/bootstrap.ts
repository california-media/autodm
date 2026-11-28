import { GetParametersByPathCommand } from '@aws-sdk/client-ssm'
import type { GetParametersByPathCommandOutput } from '@aws-sdk/client-ssm'
import { loadEnv } from '@autodm/core/env'
import type { Env } from '@autodm/core/env'

export interface SsmReader {
  send(command: GetParametersByPathCommand): Promise<GetParametersByPathCommandOutput>
}

/**
 * Lambda cold-start config: secrets live in SSM Parameter Store under `prefix` (e.g. /autodm/dev/),
 * one parameter per env key. SSM values override the function's plain environment variables.
 */
export async function loadLambdaEnv(opts: {
  base: Record<string, string | undefined>
  prefix?: string | undefined
  ssm: SsmReader
}): Promise<Env> {
  const merged: Record<string, string | undefined> = { ...opts.base }
  if (opts.prefix) {
    const path = opts.prefix.replace(/\/+$/, '')
    let nextToken: string | undefined
    do {
      const page = await opts.ssm.send(
        new GetParametersByPathCommand({ Path: path, WithDecryption: true, Recursive: false, NextToken: nextToken }),
      )
      for (const param of page.Parameters ?? []) {
        const key = param.Name?.split('/').pop()
        if (key && param.Value !== undefined) merged[key] = param.Value
      }
      nextToken = page.NextToken
    } while (nextToken)
  }
  return loadEnv(merged)
}

/** Caches a cold-start promise across invocations; a failure is not cached so the next invocation retries. */
export function memoizeAsync<T>(factory: () => Promise<T>): () => Promise<T> {
  let pending: Promise<T> | undefined
  return () => {
    pending ??= factory().catch((err: unknown) => {
      pending = undefined
      throw err
    })
    return pending
  }
}
