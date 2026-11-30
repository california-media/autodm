import { canManageWorkspace } from '@autodm/shared'
import { useQuery, useSuspenseQuery } from '@tanstack/react-query'
import { Link, createFileRoute } from '@tanstack/react-router'
import { ChevronLeft } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { AutomationEditor } from '../../../../features/automations/AutomationEditor.tsx'
import { automationQuery } from '../../../../features/automations/queries.ts'
import { RunLog } from '../../../../features/automations/RunLog.tsx'
import { PageHeader } from '../../../../features/shell/AppShell.tsx'
import { accountsQuery, workspaceQuery } from '../../../../lib/workspace.ts'

export const Route = createFileRoute('/w/$workspace/automations/$automationId')({
  component: AutomationPage,
})

function AutomationPage() {
  const { t } = useTranslation()
  const { workspace: slug, automationId } = Route.useParams()
  const { data: workspace } = useSuspenseQuery(workspaceQuery(slug))
  const detail = useQuery(automationQuery(slug, automationId))
  const accounts = useQuery(accountsQuery(slug))
  const accountId = detail.data?.automation.form.accountId
  const practice = accounts.data?.accounts.find((a) => a.id === accountId && a.provider === 'mock')
  return (
    <>
      <Link
        to="/w/$workspace/automations"
        params={{ workspace: slug }}
        className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ChevronLeft className="size-4 rtl:rotate-180" aria-hidden />
        {t('automations.editor.back')}
      </Link>
      <PageHeader title={detail.data?.automation.name ?? t('automations.title')} />
      <div className="grid gap-10">
        <AutomationEditor slug={slug} canManage={canManageWorkspace(workspace.role)} automationId={automationId} />
        <RunLog slug={slug} automationId={automationId} practiceAccountId={practice?.id} />
      </div>
    </>
  )
}
