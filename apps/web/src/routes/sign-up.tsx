import { useQuery } from '@tanstack/react-query'
import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { AuthLayout } from '../features/auth/AuthLayout.tsx'
import { GoogleButton, OrDivider } from '../features/auth/GoogleButton.tsx'
import { SignUpForm } from '../features/auth/SignUpForm.tsx'
import { redirectIfSignedIn } from '../lib/session-guards.ts'
import { authConfigQuery } from '../lib/workspace.ts'

export const Route = createFileRoute('/sign-up')({
  beforeLoad: ({ context }) => redirectIfSignedIn(context),
  component: SignUpPage,
})

function SignUpPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const config = useQuery(authConfigQuery)
  const google = config.data?.google ?? false
  return (
    <AuthLayout
      title={t('auth.signUp.title')}
      subtitle={t('auth.signUp.subtitle')}
      footer={
        <>
          {t('auth.signUp.haveAccount')}{' '}
          <Link to="/sign-in" className="font-medium text-primary hover:underline">
            {t('auth.signUp.signInLink')}
          </Link>
        </>
      }
    >
      {google ? (
        <>
          <GoogleButton enabled />
          <OrDivider />
        </>
      ) : null}
      <SignUpForm onSignedUp={(email) => void navigate({ to: '/verify-email', search: { email } })} />
    </AuthLayout>
  )
}
