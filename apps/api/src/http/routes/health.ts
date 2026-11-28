import type { HealthResponse } from '@autodm/shared'
import { Hono } from 'hono'
import type { AppDeps, AppEnv } from '../types.ts'

export function healthRoutes(deps: AppDeps) {
  return new Hono<AppEnv>().get('/health', (c) => {
    const body: HealthResponse = { status: 'ok', version: deps.env.APP_VERSION, time: new Date().toISOString() }
    c.header('cache-control', 'no-store')
    return c.json(body)
  })
}
