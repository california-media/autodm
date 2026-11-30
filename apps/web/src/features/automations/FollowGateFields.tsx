import type { SimpleAutomation } from '@autodm/shared'
import { Info } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { FormField } from '../../components/ui/form-field.tsx'
import { Input } from '../../components/ui/input.tsx'
import { NativeSelect } from '../../components/ui/native-select.tsx'
import { Textarea } from '../../components/ui/textarea.tsx'

type Gate = SimpleAutomation['followGate']

/** Spec §10.4 follow-gate settings, with the honest explanation of why a tap is needed. */
export function FollowGateFields({
  gate,
  onChange,
  errorAt,
  disabled,
}: {
  gate: Gate
  onChange: (gate: Gate) => void
  errorAt: (field: keyof Gate) => string | undefined
  disabled?: boolean
}) {
  const { t } = useTranslation()
  const set = <K extends keyof Gate>(key: K, value: Gate[K]) => onChange({ ...gate, [key]: value })
  return (
    <div className="grid gap-4">
      <p className="flex gap-2.5 rounded-lg bg-muted px-3.5 py-3 text-sm leading-relaxed text-muted-foreground">
        <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
        {t('automations.editor.gate.explain')}
      </p>
      <FormField label={t('automations.editor.gate.prompt')} error={errorAt('prompt')}>
        <Textarea rows={2} value={gate.prompt} disabled={disabled} maxLength={640} onChange={(e) => set('prompt', e.target.value)} />
      </FormField>
      {/* In the order Instagram shows them under the message. */}
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label={t('automations.editor.gate.profileButton')} error={errorAt('profileButtonLabel')}>
          <Input value={gate.profileButtonLabel} disabled={disabled} maxLength={20} onChange={(e) => set('profileButtonLabel', e.target.value)} />
        </FormField>
        <FormField label={t('automations.editor.gate.button')} error={errorAt('buttonLabel')}>
          <Input value={gate.buttonLabel} disabled={disabled} maxLength={20} onChange={(e) => set('buttonLabel', e.target.value)} />
        </FormField>
      </div>
      <FormField label={t('automations.editor.gate.notFollowing')} hint={t('automations.editor.gate.notFollowingHint')} error={errorAt('notFollowingText')}>
        <Textarea rows={2} value={gate.notFollowingText} disabled={disabled} maxLength={640} onChange={(e) => set('notFollowingText', e.target.value)} />
      </FormField>
      <FormField label={t('automations.editor.gate.unknown')} className="sm:max-w-xs">
        <NativeSelect value={gate.unknownBehaviour} disabled={disabled} onChange={(e) => set('unknownBehaviour', e.target.value === 'skip' ? 'skip' : 'send')}>
          <option value="send">{t('automations.editor.gate.send')}</option>
          <option value="skip">{t('automations.editor.gate.skip')}</option>
        </NativeSelect>
      </FormField>
    </div>
  )
}
