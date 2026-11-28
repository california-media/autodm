import { canManageWorkspace } from '@autodm/shared'
import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { AccountDetail } from '../../../features/accounts/AccountDetail.tsx'
import { workspaceQuery } from '../../../lib/workspace.ts'

export const Route = createFileRoute('/w/$workspace/accounts_/$accountId')({
  component: AccountPage,
})

function AccountPage() {
  const { workspace: slug, accountId } = Route.useParams()
  const { data: workspace } = useSuspenseQuery(workspaceQuery(slug))
  return <AccountDetail slug={slug} accountId={accountId} canManage={canManageWorkspace(workspace.role)} />
}
