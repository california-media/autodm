import { Link, createFileRoute } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { AuthLayout } from '../features/auth/AuthLayout.tsx'
import { ForgotForm } from '../features/auth/ForgotForm.tsx'

export const Route = createFileRoute('/forgot-password')({
  component: ForgotPasswordPage,
})

function ForgotPasswordPage() {
  const { t } = useTranslation()
  return (
    <AuthLayout
      title={t('auth.forgot.title')}
      subtitle={t('auth.forgot.subtitle')}
      footer={
        <Link to="/sign-in" className="font-medium text-primary hover:underline">
          {t('auth.forgot.back')}
        </Link>
      }
    >
      <ForgotForm />
    </AuthLayout>
  )
}
