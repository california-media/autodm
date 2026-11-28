import { useQueryClient } from '@tanstack/react-query'
import { createFileRoute, useRouter } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { AuthLayout } from '../features/auth/AuthLayout.tsx'
import { TwoFactorForm } from '../features/auth/TwoFactorForm.tsx'
import { resetClientState } from '../lib/client-state.ts'
import { safeNext } from '../lib/session.ts'

export const Route = createFileRoute('/two-factor')({
  validateSearch: (search: Record<string, unknown>): { next?: string } =>
    typeof search.next === 'string' ? { next: search.next } : {},
  component: TwoFactorPage,
})

function TwoFactorPage() {
  const { t } = useTranslation()
  const { next } = Route.useSearch()
  const router = useRouter()
  const queryClient = useQueryClient()
  return (
    <AuthLayout title={t('auth.twoFactor.title')} subtitle={t('auth.twoFactor.subtitle')}>
      <TwoFactorForm
        onVerified={() => {
          resetClientState(queryClient)
          void router.navigate({ href: safeNext(next) })
        }}
      />
    </AuthLayout>
  )
}
