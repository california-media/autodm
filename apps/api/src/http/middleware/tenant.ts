import type { TenantScope } from '@autodm/core/db'
import type { ObjectId } from '@autodm/core/db'
import { ForbiddenError, NotFoundError } from '@autodm/core/errors'
import { findMembership } from '@autodm/core/workspaces'
import type { Membership } from '@autodm/core/workspaces'
import { canManageWorkspace } from '@autodm/shared'
import type { Role } from '@autodm/shared'
import { createMiddleware } from 'hono/factory'
import type { AppDeps, AppEnv } from '../types.ts'

export interface Tenant {
  orgId: ObjectId
  slug: string
  role: Role
  scope: TenantScope
  membership: Membership
}

/**
 * Resolves `:workspace` to the caller's membership. Non-members get 404 (never 403) so workspace
 * addresses can't be probed. `manage` additionally requires owner or admin.
 */
export const requireMember = (deps: AppDeps, opts: { manage?: boolean } = {}) =>
  createMiddleware<AppEnv>(async (c, next) => {
    const slug = c.req.param('workspace') ?? ''
    const membership = await findMembership(deps.data, slug, c.get('user').id)
    if (!membership) throw new NotFoundError('Workspace not found')
    if (opts.manage && !canManageWorkspace(membership.role)) {
      throw new ForbiddenError('Only owners and admins can do this')
    }
    c.set('tenant', {
      orgId: membership.orgId,
      slug: membership.slug,
      role: membership.role,
      scope: deps.data.forOrg(membership.orgId),
      membership,
    })
    await next()
  })
