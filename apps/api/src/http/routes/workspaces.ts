import { recordAudit } from '@autodm/core/audit'
import { findMembership, getOverview, listWorkspaces, toWorkspace, updateWorkspace } from '@autodm/core/workspaces'
import { NotFoundError } from '@autodm/core/errors'
import { updateWorkspaceSchema } from '@autodm/shared'
import type { Overview, Workspace, WorkspaceList } from '@autodm/shared'
import { Hono } from 'hono'
import { requireUser } from '../middleware/session.ts'
import { requireMember } from '../middleware/tenant.ts'
import type { AppDeps, AppEnv } from '../types.ts'
import { parseBody } from '../validate.ts'

export function workspaceRoutes(deps: AppDeps) {
  const user = requireUser(deps.auth)
  const member = requireMember(deps)
  const manager = requireMember(deps, { manage: true })

  return new Hono<AppEnv>()
    .get('/workspaces', user, async (c) => {
      const body: WorkspaceList = { workspaces: await listWorkspaces(deps.data, c.get('user').id) }
      return c.json(body)
    })
    .get('/w/:workspace', user, member, (c) => {
      const body: Workspace = toWorkspace(c.get('tenant').membership, { billing: deps.env.BILLING_ENABLED })
      return c.json(body)
    })
    .patch('/w/:workspace', user, manager, async (c) => {
      const patch = await parseBody(c, updateWorkspaceSchema)
      const tenant = c.get('tenant')
      await updateWorkspace(deps.data, tenant.orgId, patch)
      await recordAudit(tenant.scope, {
        actorId: c.get('user').id,
        actorType: 'user',
        action: 'workspace.updated',
        target: { type: 'workspace', id: tenant.orgId.toHexString() },
        meta: { changed: Object.keys(patch).sort() },
      })
      const fresh = await findMembership(deps.data, tenant.slug, c.get('user').id)
      if (!fresh) throw new NotFoundError('Workspace not found')
      const body: Workspace = toWorkspace(fresh, { billing: deps.env.BILLING_ENABLED })
      return c.json(body)
    })
    .get('/w/:workspace/overview', user, member, async (c) => {
      const body: Overview = await getOverview(deps.data, c.get('tenant').membership)
      return c.json(body)
    })
}
