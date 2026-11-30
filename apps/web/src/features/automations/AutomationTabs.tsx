import { useTranslation } from 'react-i18next'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/tabs.tsx'
import { AutomationEditor } from './AutomationEditor.tsx'
import { RunLog } from './RunLog.tsx'

/**
 * Live automations open on their runs (is it working?); drafts open on their settings.
 * The editor stays mounted while hidden, so switching tabs never loses unsaved edits.
 */
export function AutomationTabs({
  slug,
  canManage,
  automationId,
  live,
  practiceAccountId,
}: {
  slug: string
  canManage: boolean
  automationId: string
  live: boolean
  practiceAccountId: string | undefined
}) {
  const { t } = useTranslation()
  return (
    <Tabs defaultValue={live ? 'runs' : 'edit'}>
      <TabsList>
        <TabsTrigger value="runs">{t('automations.tabs.runs')}</TabsTrigger>
        <TabsTrigger value="edit">{t('automations.tabs.edit')}</TabsTrigger>
      </TabsList>
      <TabsContent value="runs">
        <RunLog slug={slug} automationId={automationId} practiceAccountId={practiceAccountId} canManage={canManage} titleHidden />
      </TabsContent>
      <TabsContent value="edit" forceMount className="data-[state=inactive]:hidden">
        <AutomationEditor slug={slug} canManage={canManage} automationId={automationId} />
      </TabsContent>
    </Tabs>
  )
}
