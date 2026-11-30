import { canManageWorkspace } from '@autodm/shared'
import { useQuery, useSuspenseQuery } from '@tanstack/react-query'
import { Link, createFileRoute } from '@tanstack/react-router'
import { ChevronLeft } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Skeleton } from '../../../../components/ui/skeleton.tsx'
import { AutomationTabs } from '../../../../features/automations/AutomationTabs.tsx'
import { automationQuery } from '../../../../features/automations/queries.ts'
import { StatusBadge } from '../../../../features/automations/StatusBadge.tsx'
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
  const automation = detail.data?.automation
  const practice = accounts.data?.accounts.find((a) => a.id === automation?.form.accountId && a.provider === 'mock')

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
      <PageHeader
        title={automation?.name ?? t('automations.title')}
        actions={
          automation ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <StatusBadge status={automation.status} />
              {automation.activeVersion ? <span>{t('automations.version', { n: automation.activeVersion })}</span> : null}
            </div>
          ) : null
        }
      />
      {!automation ? (
        <Skeleton className="h-96 rounded-xl" />
      ) : (
        <AutomationTabs
          slug={slug}
          canManage={canManageWorkspace(workspace.role)}
          automationId={automationId}
          live={automation.activeVersion !== null}
          practiceAccountId={practice?.id}
        />
      )}
    </>
  )
}
