import { listAudit } from '@autodm/core/audit'
import type { AuditPage } from '@autodm/shared'
import { Hono } from 'hono'
import { requireUser } from '../middleware/session.ts'
import { requireMember } from '../middleware/tenant.ts'
import type { AppDeps, AppEnv } from '../types.ts'

export function auditRoutes(deps: AppDeps) {
  return new Hono<AppEnv>().get(
    '/w/:workspace/audit',
    requireUser(deps.auth),
    requireMember(deps, { manage: true }),
    async (c) => {
      const limit = Number(c.req.query('limit') ?? 50)
      const body: AuditPage = await listAudit(deps.data, c.get('tenant').scope, {
        before: c.req.query('before'),
        limit: Number.isFinite(limit) ? limit : 50,
      })
      return c.json(body)
    },
  )
}
