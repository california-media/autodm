import { createFileRoute, notFound } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { AuthLayout } from '../../features/auth/AuthLayout.tsx'
import { MockConsent } from '../../features/onboarding/MockConsent.tsx'
import { authConfigQuery } from '../../lib/workspace.ts'

/** Practice-account consent screen. Exists only where the mock provider is enabled (never in production). */
export const Route = createFileRoute('/oauth/mock')({
  validateSearch: (search: Record<string, unknown>): { state?: string; redirect_uri?: string } => ({
    ...(typeof search.state === 'string' ? { state: search.state } : {}),
    ...(typeof search.redirect_uri === 'string' ? { redirect_uri: search.redirect_uri } : {}),
  }),
  beforeLoad: async ({ context }) => {
    const config = await context.queryClient.ensureQueryData(authConfigQuery)
    if (!config.mockProvider) throw notFound()
  },
  component: MockConsentPage,
})

function MockConsentPage() {
  const { t } = useTranslation()
  const { state = '', redirect_uri: redirectUri = '' } = Route.useSearch()
  return (
    <AuthLayout title={t('mockConsent.title')}>
      <MockConsent state={state} redirectUri={redirectUri} />
    </AuthLayout>
  )
}
