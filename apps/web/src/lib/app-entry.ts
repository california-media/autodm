import type { ConnectResult, WorkspaceSummary } from '@autodm/shared'

export type AppEntryTarget =
  | { href: '/welcome' }
  | { to: '/w/$workspace'; params: { workspace: string } }
  | { to: '/w/$workspace/accounts'; params: { workspace: string }; search: { connect: ConnectResult } }

/**
 * Where /app sends someone: onboarding without a workspace, otherwise their last (or first) workspace.
 * A connection result (e.g. an expired link) is carried to Connected accounts so its message shows.
 */
export function appEntryTarget(
  workspaces: WorkspaceSummary[],
  last: string | null,
  connect: ConnectResult | undefined,
): AppEntryTarget {
  const target = workspaces.find((w) => w.slug === last) ?? workspaces[0]
  if (!target) return { href: '/welcome' }
  if (connect) return { to: '/w/$workspace/accounts', params: { workspace: target.slug }, search: { connect } }
  return { to: '/w/$workspace', params: { workspace: target.slug } }
}
