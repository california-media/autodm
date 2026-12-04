import { zodResolver } from '@hookform/resolvers/zod'
import { useMemo, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'
import { Button } from '../../components/ui/button.tsx'
import { FormField } from '../../components/ui/form-field.tsx'
import { PasswordInput } from '../../components/ui/password-input.tsx'
import { authClient } from '../../lib/auth-client.ts'
import { authErrorMessage } from './errors.ts'
import { FormError } from './FormError.tsx'

export function ResetForm({ token, onDone }: { token: string; onDone: () => void }) {
  const { t } = useTranslation()
  const [error, setError] = useState<string | null>(null)
  const schema = useMemo(
    () =>
      z
        .object({
          password: z.string().min(10, t('auth.errors.passwordTooShort')).max(128),
          confirm: z.string(),
        })
        .refine((v) => v.password === v.confirm, { path: ['confirm'], message: t('auth.errors.passwordsDontMatch') }),
    [t],
  )
  const form = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { password: '', confirm: '' } })
  const { errors, isSubmitting } = form.formState

  const onSubmit = form.handleSubmit(async ({ password }) => {
    setError(null)
    const { error: err } = await authClient.resetPassword({ newPassword: password, token })
    if (err) return setError(authErrorMessage(err, t))
    onDone()
  })

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-5">
      <FormField label={t('auth.fields.newPassword')} hint={t('auth.hints.password')} error={errors.password?.message}>
        <PasswordInput autoComplete="new-password" {...form.register('password')} />
      </FormField>
      <FormField label={t('auth.fields.confirmPassword')} error={errors.confirm?.message}>
        <PasswordInput autoComplete="new-password" {...form.register('confirm')} />
      </FormField>
      <FormError message={error} />
      <Button type="submit" size="lg" className="w-full" disabled={isSubmitting}>
        {t('auth.reset.submit')}
      </Button>
    </form>
  )
}
