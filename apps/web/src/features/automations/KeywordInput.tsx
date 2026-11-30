import { X } from 'lucide-react'
import { useId, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from '../../lib/cn.ts'

/** Words as removable chips. Enter or comma adds a word; Backspace on an empty field removes the last one. */
export function KeywordInput({
  label,
  hint,
  error,
  words,
  onChange,
  disabled,
  placeholder,
}: {
  label: string
  hint?: string | undefined
  error?: string | undefined
  words: string[]
  onChange: (words: string[]) => void
  disabled?: boolean
  placeholder?: string
}) {
  const { t } = useTranslation()
  const id = useId()
  const [draft, setDraft] = useState('')
  const commit = () => {
    const word = draft.trim().replace(/,+$/, '').trim()
    setDraft('')
    if (!word || words.some((w) => w.toLowerCase() === word.toLowerCase()) || words.length >= 20) return
    onChange([...words, word.slice(0, 50)])
  }
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault()
      commit()
    } else if (e.key === 'Backspace' && draft === '' && words.length > 0) {
      onChange(words.slice(0, -1))
    }
  }
  const message = error ?? hint
  return (
    <div className="grid gap-2">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <div
        className={cn(
          'flex min-h-10 flex-wrap items-center gap-1.5 rounded-md border border-input bg-card px-2 py-1.5 shadow-xs focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/20',
          error && 'border-destructive',
          disabled && 'opacity-60',
        )}
      >
        {words.map((w) => (
          <span key={w} className="inline-flex items-center gap-1 rounded-md bg-accent py-0.5 ps-2 pe-1 text-sm font-medium text-accent-foreground">
            {w}
            {disabled ? null : (
              <button
                type="button"
                className="grid size-5 place-items-center rounded hover:bg-background/60"
                aria-label={t('automations.editor.when.remove', { word: w })}
                onClick={() => onChange(words.filter((x) => x !== w))}
              >
                <X className="size-3.5" aria-hidden />
              </button>
            )}
          </span>
        ))}
        <input
          id={id}
          value={draft}
          disabled={disabled}
          placeholder={words.length === 0 ? placeholder : undefined}
          aria-invalid={error ? true : undefined}
          aria-describedby={message ? `${id}-message` : undefined}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKeyDown}
          onBlur={commit}
          className="h-7 min-w-24 flex-1 bg-transparent px-1 text-[0.9375rem] outline-none"
        />
      </div>
      {message ? (
        <p id={`${id}-message`} className={cn('text-[0.8125rem] leading-snug', error ? 'text-destructive' : 'text-muted-foreground')}>
          {message}
        </p>
      ) : null}
    </div>
  )
}
