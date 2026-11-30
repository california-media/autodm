import { canManageWorkspace } from '@autodm/shared'
import { useSuspenseQuery } from '@tanstack/react-query'
import { Link, createFileRoute } from '@tanstack/react-router'
import { Plus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { buttonVariants } from '../../../../components/ui/button.tsx'
import { AutomationList } from '../../../../features/automations/AutomationList.tsx'
import { PageHeader } from '../../../../features/shell/AppShell.tsx'
import { workspaceQuery } from '../../../../lib/workspace.ts'

export const Route = createFileRoute('/w/$workspace/automations/')({
  component: AutomationsPage,
})

function AutomationsPage() {
  const { t } = useTranslation()
  const { workspace: slug } = Route.useParams()
  const { data: workspace } = useSuspenseQuery(workspaceQuery(slug))
  const canManage = canManageWorkspace(workspace.role)
  return (
    <>
      <PageHeader
        title={t('automations.title')}
        subtitle={t('automations.subtitle')}
        actions={
          canManage ? (
            <Link to="/w/$workspace/automations/new" params={{ workspace: slug }} className={buttonVariants()}>
              <Plus aria-hidden />
              {t('automations.new')}
            </Link>
          ) : null
        }
      />
      <AutomationList slug={slug} canManage={canManage} />
    </>
  )
}
