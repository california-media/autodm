import { Outlet, createFileRoute, redirect } from '@tanstack/react-router'
import { useSuspenseQuery } from '@tanstack/react-query'
import { AppShell } from '../../../features/shell/AppShell.tsx'
import { ApiError } from '../../../lib/api.ts'
import { rememberWorkspace } from '../../../lib/last-workspace.ts'
import { requireSession } from '../../../lib/session-guards.ts'
import { workspaceQuery } from '../../../lib/workspace.ts'

export const Route = createFileRoute('/w/$workspace')({
  beforeLoad: async ({ context, location, params }) => {
    await requireSession({ queryClient: context.queryClient, location })
    try {
      await context.queryClient.ensureQueryData(workspaceQuery(params.workspace))
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) throw redirect({ to: '/sign-in', search: { next: location.href } })
      // Not a member (or no such workspace): go to one of yours instead.
      if (e instanceof ApiError && (e.status === 404 || e.status === 403)) throw redirect({ href: '/app' })
      throw e
    }
    rememberWorkspace(params.workspace)
  },
  component: WorkspaceLayout,
})

function WorkspaceLayout() {
  const { workspace } = Route.useParams()
  const { data } = useSuspenseQuery(workspaceQuery(workspace))
  return (
    <AppShell workspace={data}>
      <Outlet />
    </AppShell>
  )
}
