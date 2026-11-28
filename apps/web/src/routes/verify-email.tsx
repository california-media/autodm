import { useQuery } from '@tanstack/react-query'
import { Link, createFileRoute } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { AuthLayout } from '../features/auth/AuthLayout.tsx'
import { VerifyEmailPanel } from '../features/auth/VerifyEmailPanel.tsx'
import { authConfigQuery } from '../lib/workspace.ts'

export const Route = createFileRoute('/verify-email')({
  validateSearch: (search: Record<string, unknown>): { email?: string } =>
    typeof search.email === 'string' ? { email: search.email } : {},
  component: VerifyEmailPage,
})

function VerifyEmailPage() {
  const { t } = useTranslation()
  const { email } = Route.useSearch()
  const config = useQuery(authConfigQuery)
  return (
    <AuthLayout
      title={t('auth.verify.title')}
      footer={
        <>
          {t('auth.verify.wrongEmail')}{' '}
          <Link to="/sign-up" className="font-medium text-primary hover:underline">
            {t('auth.verify.startOver')}
          </Link>
        </>
      }
    >
      <VerifyEmailPanel email={email} devInbox={config.data?.devMailbox ?? false} />
    </AuthLayout>
  )
}
