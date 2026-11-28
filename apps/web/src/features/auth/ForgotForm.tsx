import { zodResolver } from '@hookform/resolvers/zod'
import { MailCheck } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'
import { Alert, AlertDescription } from '../../components/ui/alert.tsx'
import { Button } from '../../components/ui/button.tsx'
import { FormField } from '../../components/ui/form-field.tsx'
import { Input } from '../../components/ui/input.tsx'
import { authClient } from '../../lib/auth-client.ts'

/** Always shows the same confirmation, so the page can't be used to find out who has an account. */
export function ForgotForm() {
  const { t } = useTranslation()
  const [sent, setSent] = useState(false)
  const schema = useMemo(() => z.object({ email: z.email(t('auth.errors.emailInvalid')) }), [t])
  const form = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { email: '' } })

  const onSubmit = form.handleSubmit(async ({ email }) => {
    await authClient.requestPasswordReset({ email, redirectTo: `${window.location.origin}/reset-password` }).catch(() => undefined)
    setSent(true)
  })

  if (sent) {
    return (
      <Alert variant="success">
        <MailCheck aria-hidden />
        <AlertDescription className="text-foreground">{t('auth.forgot.sent')}</AlertDescription>
      </Alert>
    )
  }

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-5">
      <FormField label={t('auth.fields.email')} error={form.formState.errors.email?.message}>
        <Input type="email" autoComplete="email" inputMode="email" {...form.register('email')} />
      </FormField>
      <Button type="submit" size="lg" className="w-full" disabled={form.formState.isSubmitting}>
        {t('auth.forgot.submit')}
      </Button>
    </form>
  )
}
