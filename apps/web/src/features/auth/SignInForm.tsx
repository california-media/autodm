import { zodResolver } from '@hookform/resolvers/zod'
import { useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'
import { Button } from '../../components/ui/button.tsx'
import { FormField } from '../../components/ui/form-field.tsx'
import { Input } from '../../components/ui/input.tsx'
import { PasswordInput } from '../../components/ui/password-input.tsx'
import { authClient } from '../../lib/auth-client.ts'
import { authErrorMessage } from './errors.ts'
import type { AuthError } from './errors.ts'
import { FormError } from './FormError.tsx'

export function SignInForm({
  onSignedIn,
  onTwoFactor,
  forgotLink,
}: {
  onSignedIn: () => void
  onTwoFactor: () => void
  /** The page supplies its router link so the form stays router-agnostic. */
  forgotLink?: ReactNode
}) {
  const { t } = useTranslation()
  const [error, setError] = useState<AuthError | null>(null)
  const [resent, setResent] = useState(false)
  const schema = useMemo(
    () =>
      z.object({
        email: z.email(t('auth.errors.emailInvalid')),
        password: z.string().min(1, t('auth.errors.required')),
      }),
    [t],
  )
  const form = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { email: '', password: '' } })
  const { errors, isSubmitting } = form.formState

  const onSubmit = form.handleSubmit(async (values) => {
    setError(null)
    setResent(false)
    const { data, error: err } = await authClient.signIn.email(values)
    if (err) return setError(err)
    if (data && 'twoFactorRedirect' in data && data.twoFactorRedirect) return onTwoFactor()
    onSignedIn()
  })

  const resend = async () => {
    await authClient.sendVerificationEmail({
      email: form.getValues('email'),
      callbackURL: `${window.location.origin}/welcome`,
    })
    setResent(true)
  }

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-5">
      <FormField label={t('auth.fields.email')} error={errors.email?.message}>
        <Input type="email" autoComplete="email" inputMode="email" {...form.register('email')} />
      </FormField>
      <FormField
        label={t('auth.fields.password')}
        error={errors.password?.message}
        labelAside={forgotLink}
      >
        <PasswordInput autoComplete="current-password" {...form.register('password')} />
      </FormField>
      <FormError
        message={error ? authErrorMessage(error, t) : null}
        action={
          error?.code === 'EMAIL_NOT_VERIFIED' ? (
            resent ? (
              <span className="text-muted-foreground">{t('auth.verify.resent')}</span>
            ) : (
              <Button type="button" variant="link" className="h-auto p-0" onClick={() => void resend()}>
                {t('auth.verify.resend')}
              </Button>
            )
          ) : null
        }
      />
      <Button type="submit" size="lg" className="w-full" disabled={isSubmitting}>
        {t('auth.signIn.submit')}
      </Button>
    </form>
  )
}
