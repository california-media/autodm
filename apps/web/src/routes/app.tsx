import { createFileRoute, redirect } from '@tanstack/react-router'
import { lastWorkspace } from '../lib/last-workspace.ts'
import { requireSession } from '../lib/session-guards.ts'
import { workspacesQuery } from '../lib/workspace.ts'

/** Entry after sign-in: your last workspace, the first one, or onboarding if you have none. */
export const Route = createFileRoute('/app')({
  beforeLoad: async ({ context, location }) => {
    await requireSession({ queryClient: context.queryClient, location })
    const { workspaces } = await context.queryClient.fetchQuery(workspacesQuery)
    if (workspaces.length === 0) throw redirect({ href: '/welcome' })
    const last = lastWorkspace()
    const target = workspaces.find((w) => w.slug === last) ?? workspaces[0]
    throw redirect({ to: '/w/$workspace', params: { workspace: target!.slug } })
  },
})
