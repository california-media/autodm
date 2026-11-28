import { Children, cloneElement, isValidElement, useId } from 'react'
import type { ReactElement, ReactNode } from 'react'
import { cn } from '../../lib/cn.ts'
import { Label } from './label.tsx'

interface ControlProps {
  id?: string
  'aria-describedby'?: string
  'aria-invalid'?: boolean | 'true' | 'false'
}

/** Label + control + hint/error, wired for screen readers. The single child is the control. */
export function FormField({
  label,
  hint,
  error,
  children,
  className,
  labelAside,
}: {
  label: ReactNode
  hint?: ReactNode
  error?: string | undefined
  children: ReactElement<ControlProps>
  className?: string
  labelAside?: ReactNode
}) {
  const id = useId()
  const messageId = `${id}-message`
  const message = error ?? hint
  const control = Children.only(children)
  const wired = isValidElement(control)
    ? cloneElement(control, {
        id,
        ...(message ? { 'aria-describedby': messageId } : {}),
        ...(error ? { 'aria-invalid': true } : {}),
      })
    : control

  return (
    <div className={cn('grid gap-2', className)}>
      <div className="flex items-baseline justify-between gap-3">
        <Label htmlFor={id}>{label}</Label>
        {labelAside}
      </div>
      {wired}
      {message ? (
        <p id={messageId} className={cn('text-[0.8125rem] leading-snug', error ? 'text-destructive' : 'text-muted-foreground')}>
          {message}
        </p>
      ) : null}
    </div>
  )
}
