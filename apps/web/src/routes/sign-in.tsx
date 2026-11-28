import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, createFileRoute, useRouter } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { AuthLayout } from '../features/auth/AuthLayout.tsx'
import { GoogleButton, OrDivider } from '../features/auth/GoogleButton.tsx'
import { SignInForm } from '../features/auth/SignInForm.tsx'
import { resetClientState } from '../lib/client-state.ts'
import { safeNext } from '../lib/session.ts'
import { redirectIfSignedIn } from '../lib/session-guards.ts'
import { authConfigQuery } from '../lib/workspace.ts'

export const Route = createFileRoute('/sign-in')({
  validateSearch: (search: Record<string, unknown>): { next?: string } =>
    typeof search.next === 'string' ? { next: search.next } : {},
  beforeLoad: ({ context }) => redirectIfSignedIn(context),
  component: SignInPage,
})

function SignInPage() {
  const { t } = useTranslation()
  const { next } = Route.useSearch()
  const router = useRouter()
  const queryClient = useQueryClient()
  const config = useQuery(authConfigQuery)

  const onSignedIn = async () => {
    resetClientState(queryClient)
    await router.navigate({ href: safeNext(next) })
  }

  return (
    <AuthLayout
      title={t('auth.signIn.title')}
      subtitle={t('auth.signIn.subtitle')}
      footer={
        <>
          {t('auth.signIn.noAccount')}{' '}
          <Link to="/sign-up" className="font-medium text-primary hover:underline">
            {t('auth.signIn.signUpLink')}
          </Link>
        </>
      }
    >
      {config.data?.google ? (
        <>
          <GoogleButton enabled />
          <OrDivider />
        </>
      ) : null}
      <SignInForm
        onSignedIn={() => void onSignedIn()}
        onTwoFactor={() => void router.navigate({ to: '/two-factor', search: next ? { next } : {} })}
        forgotLink={
          <Link to="/forgot-password" className="text-[0.8125rem] font-medium text-primary hover:underline">
            {t('auth.signIn.forgot')}
          </Link>
        }
      />
    </AuthLayout>
  )
}
