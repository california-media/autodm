import { canManageWorkspace } from '@autodm/shared'
import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../../components/ui/tabs.tsx'
import { ActivityLog } from '../../../features/settings/ActivityLog.tsx'
import { SecuritySettings } from '../../../features/settings/SecuritySettings.tsx'
import { WorkspaceSettings } from '../../../features/settings/WorkspaceSettings.tsx'
import { PageHeader } from '../../../features/shell/AppShell.tsx'
import { workspaceQuery } from '../../../lib/workspace.ts'

const TABS = ['workspace', 'security', 'activity'] as const
type Tab = (typeof TABS)[number]

export const Route = createFileRoute('/w/$workspace/settings')({
  validateSearch: (search: Record<string, unknown>): { tab?: Tab } =>
    TABS.includes(search.tab as Tab) ? { tab: search.tab as Tab } : {},
  component: SettingsPage,
})

function SettingsPage() {
  const { t } = useTranslation()
  const { workspace: slug } = Route.useParams()
  const { tab = 'workspace' } = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  const { data: workspace } = useSuspenseQuery(workspaceQuery(slug))

  return (
    <>
      <PageHeader title={t('settings.title')} />
      <Tabs value={tab} onValueChange={(v) => void navigate({ search: { tab: v as Tab } })}>
        <TabsList>
          {TABS.map((key) => (
            <TabsTrigger key={key} value={key}>
              {t(`settings.tabs.${key}`)}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="workspace">
          <WorkspaceSettings key={`${workspace.name}|${workspace.timezone}`} workspace={workspace} />
        </TabsContent>
        <TabsContent value="security">
          <SecuritySettings />
        </TabsContent>
        <TabsContent value="activity">
          {canManageWorkspace(workspace.role) ? (
            <ActivityLog slug={slug} />
          ) : (
            <p className="text-sm text-muted-foreground">{t('settings.activity.readOnly')}</p>
          )}
        </TabsContent>
      </Tabs>
    </>
  )
}
