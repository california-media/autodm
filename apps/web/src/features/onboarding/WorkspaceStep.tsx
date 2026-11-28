import { isValidTimeZone, timeZones } from '@autodm/shared'
import { useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../components/ui/button.tsx'
import { FormField } from '../../components/ui/form-field.tsx'
import { Input } from '../../components/ui/input.tsx'
import { NativeSelect } from '../../components/ui/native-select.tsx'
import { authClient } from '../../lib/auth-client.ts'
import { slugify } from '../../lib/workspace.ts'
import { FormError } from '../auth/FormError.tsx'

export function browserTimeZone(): string {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
  return tz && isValidTimeZone(tz) ? tz : 'UTC'
}

function randomSuffix(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => (b % 36).toString(36)).join('')
}

export function WorkspaceStep({
  onCreated,
  defaultTimeZone = browserTimeZone(),
}: {
  onCreated: (slug: string) => void
  defaultTimeZone?: string
}) {
  const { t } = useTranslation()
  const zones = useMemo(() => [...timeZones()].sort(), [])
  const [name, setName] = useState('')
  const [timezone, setTimezone] = useState(defaultTimeZone)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const trimmed = name.trim()
    if (!trimmed) return setError(t('auth.errors.required'))
    setBusy(true)
    setError(null)
    const base = slugify(trimmed)
    let result = await authClient.organization.create({ name: trimmed, slug: base, timezone })
    const code = result.error?.code ?? ''
    if (result.error && (code.includes('SLUG') || code.includes('ALREADY_EXISTS'))) {
      result = await authClient.organization.create({ name: trimmed, slug: `${base.slice(0, 35)}-${randomSuffix()}`, timezone })
    }
    setBusy(false)
    if (result.error || !result.data) return setError(result.error?.message ?? t('common.errorGeneric'))
    onCreated(result.data.slug)
  }

  return (
    <form onSubmit={(e) => void submit(e)} noValidate className="grid gap-5">
      <FormField label={t('onboarding.workspace.name')}>
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t('onboarding.workspace.namePlaceholder')}
          maxLength={60}
          autoFocus
        />
      </FormField>
      <FormField label={t('onboarding.workspace.timezone')} hint={t('onboarding.workspace.timezoneHint')}>
        <NativeSelect value={timezone} onChange={(e) => setTimezone(e.target.value)}>
          {zones.map((z) => (
            <option key={z} value={z}>
              {z.replaceAll('_', ' ')}
            </option>
          ))}
        </NativeSelect>
      </FormField>
      <FormError message={error} />
      <Button type="submit" size="lg" className="w-full" disabled={busy}>
        {t('onboarding.workspace.submit')}
      </Button>
    </form>
  )
}
