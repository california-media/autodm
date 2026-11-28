import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert, AlertDescription } from '../components/ui/alert.tsx'
import { Button } from '../components/ui/button.tsx'
import { AuthLayout } from '../features/auth/AuthLayout.tsx'
import { ResetForm } from '../features/auth/ResetForm.tsx'

export const Route = createFileRoute('/reset-password')({
  validateSearch: (search: Record<string, unknown>): { token?: string; error?: string } => ({
    ...(typeof search.token === 'string' ? { token: search.token } : {}),
    ...(typeof search.error === 'string' ? { error: search.error } : {}),
  }),
  component: ResetPasswordPage,
})

function ResetPasswordPage() {
  const { t } = useTranslation()
  const { token, error } = Route.useSearch()
  const navigate = useNavigate()
  const [done, setDone] = useState(false)

  return (
    <AuthLayout title={t('auth.reset.title')}>
      {done ? (
        <div className="grid gap-5">
          <Alert variant="success">
            <AlertDescription className="text-foreground">{t('auth.reset.done')}</AlertDescription>
          </Alert>
          <Button size="lg" onClick={() => void navigate({ to: '/sign-in' })}>
            {t('auth.signIn.submit')}
          </Button>
        </div>
      ) : token && !error ? (
        <ResetForm token={token} onDone={() => setDone(true)} />
      ) : (
        <div className="grid gap-5">
          <Alert variant="destructive">
            <AlertDescription className="text-foreground">
              {error ? t('auth.errors.resetExpired') : t('auth.reset.missingToken')}
            </AlertDescription>
          </Alert>
          <Link to="/forgot-password" className="font-medium text-primary hover:underline">
            {t('auth.forgot.submit')}
          </Link>
        </div>
      )}
    </AuthLayout>
  )
}
