import { zodResolver } from '@hookform/resolvers/zod'
import { useMemo, useState } from 'react'
import { useForm } from 'react-hook-form'
import { Trans, useTranslation } from 'react-i18next'
import { z } from 'zod'
import { Button } from '../../components/ui/button.tsx'
import { FormField } from '../../components/ui/form-field.tsx'
import { Input } from '../../components/ui/input.tsx'
import { PasswordInput } from '../../components/ui/password-input.tsx'
import { authClient } from '../../lib/auth-client.ts'
import { authErrorMessage } from './errors.ts'
import { FormError } from './FormError.tsx'

export function SignUpForm({ onSignedUp }: { onSignedUp: (email: string) => void }) {
  const { t } = useTranslation()
  const [error, setError] = useState<string | null>(null)
  const schema = useMemo(
    () =>
      z.object({
        name: z.string().trim().min(1, t('auth.errors.nameRequired')).max(80),
        email: z.email(t('auth.errors.emailInvalid')),
        password: z.string().min(10, t('auth.errors.passwordTooShort')).max(128),
      }),
    [t],
  )
  const form = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { name: '', email: '', password: '' } })
  const { errors, isSubmitting } = form.formState

  const onSubmit = form.handleSubmit(async (values) => {
    setError(null)
    const { error: err } = await authClient.signUp.email({
      ...values,
      callbackURL: `${window.location.origin}/welcome`,
    })
    if (err) return setError(authErrorMessage(err, t))
    onSignedUp(values.email)
  })

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-5">
      <FormField label={t('auth.fields.name')} error={errors.name?.message}>
        <Input autoComplete="name" {...form.register('name')} />
      </FormField>
      <FormField label={t('auth.fields.email')} error={errors.email?.message}>
        <Input type="email" autoComplete="email" inputMode="email" {...form.register('email')} />
      </FormField>
      <FormField label={t('auth.fields.password')} hint={t('auth.hints.password')} error={errors.password?.message}>
        <PasswordInput autoComplete="new-password" {...form.register('password')} />
      </FormField>
      <FormError message={error} />
      <Button type="submit" size="lg" className="w-full" disabled={isSubmitting}>
        {t('auth.signUp.submit')}
      </Button>
      <p className="text-center text-xs leading-relaxed text-muted-foreground">
        <Trans
          i18nKey="auth.signUp.terms"
          components={{
            terms: <a href="/terms" className="underline underline-offset-2 hover:text-foreground" />,
            privacy: <a href="/privacy" className="underline underline-offset-2 hover:text-foreground" />,
          }}
        />
      </p>
    </form>
  )
}
