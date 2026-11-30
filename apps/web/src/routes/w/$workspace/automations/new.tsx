import { canManageWorkspace } from '@autodm/shared'
import { useSuspenseQuery } from '@tanstack/react-query'
import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { ChevronLeft } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { AutomationEditor } from '../../../../features/automations/AutomationEditor.tsx'
import { PageHeader } from '../../../../features/shell/AppShell.tsx'
import { workspaceQuery } from '../../../../lib/workspace.ts'

export const Route = createFileRoute('/w/$workspace/automations/new')({
  component: NewAutomationPage,
})

function NewAutomationPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { workspace: slug } = Route.useParams()
  const { data: workspace } = useSuspenseQuery(workspaceQuery(slug))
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
      <PageHeader title={t('automations.editor.newTitle')} />
      <AutomationEditor
        slug={slug}
        canManage={canManageWorkspace(workspace.role)}
        onCreated={(automationId) => void navigate({ to: '/w/$workspace/automations/$automationId', params: { workspace: slug, automationId } })}
      />
    </>
  )
}
