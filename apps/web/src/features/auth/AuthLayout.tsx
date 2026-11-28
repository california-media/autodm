import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ConversationScene } from '../../marketing/ConversationScene.tsx'
import { Wordmark } from '../../marketing/Wordmark.tsx'

/** Sign-in family layout: the form on one side, the product's core moment on the other (wide screens). */
export function AuthLayout({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string
  subtitle?: ReactNode
  children: ReactNode
  footer?: ReactNode
}) {
  const { t } = useTranslation()
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      <div className="flex flex-col px-6 py-6 sm:px-10">
        <a href="/" aria-label={t('app.home')} className="self-start rounded-md">
          <Wordmark label={t('app.name')} />
        </a>
        <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-12">
          <h1 className="text-[1.75rem] leading-tight font-semibold tracking-[-0.025em]">{title}</h1>
          {subtitle ? <p className="mt-2 text-[0.9375rem] leading-relaxed text-muted-foreground">{subtitle}</p> : null}
          <div className="mt-8">{children}</div>
          {footer ? <div className="mt-8 text-sm text-muted-foreground">{footer}</div> : null}
        </main>
      </div>
      <aside className="hidden border-s bg-muted/50 lg:flex lg:flex-col lg:justify-center lg:px-14 xl:px-20">
        <div className="mx-auto w-full max-w-md">
          <ConversationScene />
          <p className="mt-14 max-w-sm text-lg leading-relaxed text-balance text-muted-foreground">{t('auth.showcase')}</p>
        </div>
      </aside>
    </div>
  )
}
