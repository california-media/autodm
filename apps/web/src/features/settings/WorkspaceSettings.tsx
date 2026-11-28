import { canManageWorkspace, timeZones, updateWorkspaceSchema, workspaceSchema } from '@autodm/shared'
import type { Workspace } from '@autodm/shared'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../components/ui/button.tsx'
import { FormField } from '../../components/ui/form-field.tsx'
import { Input } from '../../components/ui/input.tsx'
import { NativeSelect } from '../../components/ui/native-select.tsx'
import { ApiError, apiFetch } from '../../lib/api.ts'

export function WorkspaceSettings({ workspace }: { workspace: Workspace }) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const editable = canManageWorkspace(workspace.role)
  const zones = useMemo(() => [...timeZones()].sort(), [])
  // What's saved on the server; compared against the inputs to know what changed.
  const [baseline, setBaseline] = useState({ name: workspace.name, timezone: workspace.timezone })
  const [name, setName] = useState(workspace.name)
  const [timezone, setTimezone] = useState(workspace.timezone)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const changes = {
    ...(name.trim() !== baseline.name ? { name } : {}),
    ...(timezone !== baseline.timezone ? { timezone } : {}),
  }
  const dirty = Object.keys(changes).length > 0

  const save = useMutation({
    mutationFn: async () => {
      const patch = updateWorkspaceSchema.parse(changes)
      return apiFetch(`/v1/w/${workspace.slug}`, workspaceSchema, { method: 'PATCH', body: JSON.stringify(patch) })
    },
    onSuccess: async (fresh) => {
      setBaseline({ name: fresh.name, timezone: fresh.timezone })
      setName(fresh.name)
      queryClient.setQueryData(['workspace', workspace.slug], fresh)
      await queryClient.invalidateQueries({ queryKey: ['workspaces'] })
      setSaved(true)
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : t('common.errorGeneric')),
  })

  const submit = (e: FormEvent) => {
    e.preventDefault()
    setSaved(false)
    setError(null)
    if (dirty) save.mutate()
  }

  return (
    <form onSubmit={submit} className="grid max-w-xl gap-6">
      <div>
        <h2 className="font-semibold tracking-tight">{t('settings.workspace.title')}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{t('settings.workspace.body')}</p>
      </div>
      <FormField label={t('settings.workspace.name')} error={error ?? undefined}>
        <Input value={name} onChange={(e) => setName(e.target.value)} disabled={!editable} maxLength={60} />
      </FormField>
      <FormField label={t('settings.workspace.timezone')}>
        <NativeSelect value={timezone} onChange={(e) => setTimezone(e.target.value)} disabled={!editable}>
          {zones.map((z) => (
            <option key={z} value={z}>
              {z.replaceAll('_', ' ')}
            </option>
          ))}
        </NativeSelect>
      </FormField>
      {editable ? (
        <div className="flex items-center gap-4">
          <Button type="submit" disabled={!dirty || save.isPending}>
            {save.isPending ? t('common.saving') : t('common.save')}
          </Button>
          {saved && !dirty ? (
            <span role="status" className="flex items-center gap-1.5 text-sm text-success">
              <CheckCircle2 className="size-4" aria-hidden />
              {t('common.saved')}
            </span>
          ) : null}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{t('settings.workspace.readOnly')}</p>
      )}
    </form>
  )
}
