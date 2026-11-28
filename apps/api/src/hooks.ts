import { recordAudit } from '@autodm/core/audit'
import type { OrganizationLifecycleHooks } from '@autodm/core/auth'
import type { DataAccess } from '@autodm/core/data'
import { ObjectId } from '@autodm/core/db'

/** Better Auth lifecycle → AutoDM side effects (activity log). */
export function organizationHooks(data: DataAccess): OrganizationLifecycleHooks {
  return {
    onCreated: async (org, userId) => {
      await recordAudit(data.forOrg(new ObjectId(org.id)), {
        actorId: userId,
        actorType: 'user',
        action: 'workspace.created',
        target: { type: 'workspace', id: org.id },
        meta: { name: org.name },
      })
    },
  }
}
