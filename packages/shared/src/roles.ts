/** Workspace roles. `member` is shown to customers as "Agent". */
export const ROLES = ['owner', 'admin', 'member'] as const

export type Role = (typeof ROLES)[number]

export function canManageWorkspace(role: Role): boolean {
  return role === 'owner' || role === 'admin'
}
