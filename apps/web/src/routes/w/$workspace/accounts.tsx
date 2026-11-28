import { CONNECT_RESULTS, canManageWorkspace } from '@autodm/shared'
import type { ConnectResult } from '@autodm/shared'
import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { AccountsPanel, ConnectResultAlert } from '../../../features/accounts/AccountsPanel.tsx'
import { PageHeader } from '../../../features/shell/AppShell.tsx'
import { workspaceQuery } from '../../../lib/workspace.ts'

export const Route = createFileRoute('/w/$workspace/accounts')({
  validateSearch: (search: Record<string, unknown>): { connect?: ConnectResult } =>
    CONNECT_RESULTS.includes(search.connect as ConnectResult) ? { connect: search.connect as ConnectResult } : {},
  component: AccountsPage,
})

function AccountsPage() {
  const { t } = useTranslation()
  const { workspace: slug } = Route.useParams()
  const { connect } = Route.useSearch()
  const { data: workspace } = useSuspenseQuery(workspaceQuery(slug))
  return (
    <>
      <PageHeader title={t('accounts.title')} subtitle={t('accounts.subtitle')} />
      <ConnectResultAlert result={connect} />
      <AccountsPanel slug={slug} canManage={canManageWorkspace(workspace.role)} />
    </>
  )
}
