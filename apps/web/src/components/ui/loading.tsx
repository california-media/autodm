import { useRouterState } from '@tanstack/react-router'
import { LoaderCircle } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { ComponentProps } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from '../../lib/cn.ts'

/** Spinning circle for "working on it". Decorative: the busy element carries the meaning. */
export function Spinner({ className, ...props }: ComponentProps<'svg'>) {
  return <LoaderCircle data-slot="spinner" aria-hidden className={cn('motion-safe:animate-spin', className)} {...props} />
}

/** Shown in place of a page whose data or code is still on its way. */
export function PageLoading({ className }: { className?: string }) {
  const { t } = useTranslation()
  return (
    <div role="status" className={cn('flex min-h-[60dvh] items-center justify-center gap-2.5 text-sm text-muted-foreground', className)}>
      <Spinner className="size-5" />
      <span>{t('common.loading')}</span>
    </div>
  )
}

/** Wait before showing, so quick page changes don't flash a bar. */
const SHOW_AFTER_MS = 150

/** Thin bar across the top of the window while a page change is loading. */
export function ProgressBar({ active }: { active: boolean }) {
  const { t } = useTranslation()
  const [shown, setShown] = useState(false)

  useEffect(() => {
    if (!active) return
    const timer = setTimeout(() => setShown(true), SHOW_AFTER_MS)
    // Loading ended (or restarted): hide, so the next load waits again before showing.
    return () => {
      clearTimeout(timer)
      setShown(false)
    }
  }, [active])

  if (!active || !shown) return null
  return (
    <div
      data-testid="route-progress"
      role="progressbar"
      aria-label={t('common.loading')}
      className="pointer-events-none fixed inset-x-0 top-0 z-[100] h-0.5 overflow-hidden bg-primary/15 rtl:-scale-x-100"
    >
      <div className="h-full w-1/3 bg-primary motion-safe:animate-route-progress motion-reduce:w-full" />
    </div>
  )
}

/** The top bar, driven by the router: on while a new page's code or data loads. */
export function RouteProgress() {
  const active = useRouterState({ select: (s) => s.status === 'pending' || s.isLoading })
  return <ProgressBar active={active} />
}
