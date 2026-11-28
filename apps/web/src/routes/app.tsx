import { CONNECT_RESULTS } from '@autodm/shared'
import type { ConnectResult } from '@autodm/shared'
import { createFileRoute, redirect } from '@tanstack/react-router'
import { appEntryTarget } from '../lib/app-entry.ts'
import { lastWorkspace } from '../lib/last-workspace.ts'
import { requireSession } from '../lib/session-guards.ts'
import { workspacesQuery } from '../lib/workspace.ts'

/** Entry after sign-in: your last workspace, the first one, or onboarding if you have none. */
export const Route = createFileRoute('/app')({
  validateSearch: (search: Record<string, unknown>): { connect?: ConnectResult } =>
    CONNECT_RESULTS.includes(search.connect as ConnectResult) ? { connect: search.connect as ConnectResult } : {},
  beforeLoad: async ({ context, location, search }) => {
    await requireSession({ queryClient: context.queryClient, location })
    const { workspaces } = await context.queryClient.fetchQuery({ ...workspacesQuery, staleTime: 0 })
    const target = appEntryTarget(workspaces, lastWorkspace(), search.connect)
    if ('href' in target) throw redirect({ href: target.href })
    if (target.to === '/w/$workspace/accounts') {
      throw redirect({ to: target.to, params: target.params, search: target.search })
    }
    throw redirect({ to: target.to, params: target.params })
  },
})
