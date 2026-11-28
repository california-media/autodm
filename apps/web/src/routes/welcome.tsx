import { useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, redirect, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert, AlertDescription } from '../components/ui/alert.tsx'
import { Button } from '../components/ui/button.tsx'
import { Skeleton } from '../components/ui/skeleton.tsx'
import { AuthLayout } from '../features/auth/AuthLayout.tsx'
import { ConnectStep } from '../features/onboarding/ConnectStep.tsx'
import { WorkspaceStep } from '../features/onboarding/WorkspaceStep.tsx'
import { requireSession } from '../lib/session-guards.ts'
import { providersQuery, workspacesQuery } from '../lib/workspace.ts'

export const Route = createFileRoute('/welcome')({
  validateSearch: (search: Record<string, unknown>): { new?: 1 } =>
    search.new === 1 || search.new === '1' ? { new: 1 } : {},
  beforeLoad: async ({ context, location, search }) => {
    await requireSession({ queryClient: context.queryClient, location })
    if (search.new) return
    const { workspaces } = await context.queryClient.fetchQuery(workspacesQuery)
    if (workspaces.length > 0) throw redirect({ href: '/app' })
  },
  component: WelcomePage,
})

function WelcomePage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [slug, setSlug] = useState<string | null>(null)
  const providers = useQuery({ ...providersQuery(slug ?? ''), enabled: slug !== null })

  const goToWorkspace = () => slug && void navigate({ to: '/w/$workspace', params: { workspace: slug } })

  return (
    <AuthLayout
      title={slug ? t('onboarding.connect.title') : t('onboarding.workspace.title')}
      subtitle={
        <>
          <span className="mb-3 block text-xs font-medium text-primary">{t('onboarding.progress', { step: slug ? 2 : 1 })}</span>
          {slug ? t('onboarding.connect.body') : t('onboarding.workspace.body')}
        </>
      }
    >
      {!slug ? (
        <WorkspaceStep
          onCreated={(created) => {
            void queryClient.invalidateQueries({ queryKey: workspacesQuery.queryKey })
            setSlug(created)
          }}
        />
      ) : providers.isPending ? (
        <Skeleton className="h-32 rounded-lg" />
      ) : providers.data ? (
        <ConnectStep slug={slug} providers={providers.data.providers} onSkip={goToWorkspace} />
      ) : (
        <div className="grid gap-4">
          <Alert>
            <AlertDescription>{t('onboarding.connect.loadError')}</AlertDescription>
          </Alert>
          <Button onClick={goToWorkspace}>{t('common.continue')}</Button>
        </div>
      )}
    </AuthLayout>
  )
}
