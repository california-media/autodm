import { Plus, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../components/ui/button.tsx'
import { FormField } from '../../components/ui/form-field.tsx'
import { Textarea } from '../../components/ui/textarea.tsx'

/** Up to five versions of the public reply; the engine rotates between them. */
export function ReplyVariants({
  variants,
  onChange,
  errorAt,
  disabled,
}: {
  variants: string[]
  onChange: (variants: string[]) => void
  errorAt: (index: number) => string | undefined
  disabled?: boolean
}) {
  const { t } = useTranslation()
  return (
    <div className="grid gap-3">
      {variants.map((v, i) => (
        <FormField
          key={i}
          label={t('automations.editor.public.variant', { n: i + 1 })}
          error={errorAt(i)}
          labelAside={
            variants.length > 1 && !disabled ? (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="-my-2 size-7"
                aria-label={t('automations.editor.public.remove', { n: i + 1 })}
                onClick={() => onChange(variants.filter((_, j) => j !== i))}
              >
                <Trash2 className="size-3.5" aria-hidden />
              </Button>
            ) : undefined
          }
        >
          <Textarea rows={2} value={v} disabled={disabled} maxLength={300} onChange={(e) => onChange(variants.map((x, j) => (j === i ? e.target.value : x)))} />
        </FormField>
      ))}
      {variants.length < 5 && !disabled ? (
        <Button type="button" variant="ghost" size="sm" className="justify-self-start" onClick={() => onChange([...variants, ''])}>
          <Plus aria-hidden />
          {t('automations.editor.public.add')}
        </Button>
      ) : null}
    </div>
  )
}
