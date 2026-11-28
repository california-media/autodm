import { MessageCircleReply, PenLine, UserCheck } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { buttonVariants } from '../../components/ui/button.tsx'
import { ConversationScene } from '../ConversationScene.tsx'
import { Wordmark } from '../Wordmark.tsx'

const BENEFITS = [
  { key: 'instant', icon: MessageCircleReply },
  { key: 'voice', icon: PenLine },
  { key: 'followers', icon: UserCheck },
] as const

export function LandingPage() {
  const { t } = useTranslation()

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-6 py-6">
        <a href="/" aria-label={t('app.home')} className="rounded-md">
          <Wordmark label={t('app.name')} />
        </a>
        <nav className="flex items-center gap-2">
          <a href="/sign-in" className={buttonVariants({ variant: 'ghost', size: 'sm' })}>
            {t('landing.signIn')}
          </a>
          <a href="/sign-up" className={buttonVariants({ size: 'sm' })}>
            {t('landing.createAccount')}
          </a>
        </nav>
      </header>

      <main className="flex-1">
        <section className="mx-auto grid w-full max-w-6xl items-center gap-16 px-6 pt-8 pb-20 md:grid-cols-[1.08fr_1fr] md:pt-20 md:pb-28 lg:gap-24">
          <div>
            <h1 className="text-[2.625rem] leading-[1.02] font-[680] tracking-[-0.038em] text-balance sm:text-6xl lg:text-[4.25rem]">
              {t('landing.title')}
            </h1>
            <p className="mt-6 max-w-[33rem] text-lg leading-relaxed text-pretty text-muted-foreground">
              {t('landing.subtitle')}
            </p>
            <div className="mt-9 flex flex-wrap items-center gap-x-5 gap-y-3">
              <a href="/sign-up" className={buttonVariants({ size: 'lg' })}>
                {t('landing.cta')}
              </a>
              <p className="text-sm text-muted-foreground">{t('landing.ctaNote')}</p>
            </div>
          </div>
          <ConversationScene />
        </section>

        <section aria-labelledby="benefits-heading" className="border-t">
          <div className="mx-auto w-full max-w-6xl px-6 py-16 md:py-24">
            <h2 id="benefits-heading" className="sr-only">
              {t('landing.benefitsHeading')}
            </h2>
            <ul className="grid gap-12 md:grid-cols-3 md:gap-12">
              {BENEFITS.map(({ key, icon: Icon }) => (
                <li key={key} className="max-w-sm">
                  <Icon className="size-5 text-primary" aria-hidden />
                  <h3 className="mt-4 text-[1.0625rem] font-semibold tracking-[-0.01em]">
                    {t(`landing.benefits.${key}.title`)}
                  </h3>
                  <p className="mt-2 leading-relaxed text-muted-foreground">{t(`landing.benefits.${key}.body`)}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </main>

      <footer className="border-t">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-8 text-sm text-muted-foreground">
          <span>{t('landing.footer', { year: new Date().getFullYear() })}</span>
          <nav aria-label={t('landing.legal')} className="flex flex-wrap gap-x-6 gap-y-2">
            <a href="/privacy" className="hover:text-foreground">{t('landing.privacy')}</a>
            <a href="/terms" className="hover:text-foreground">{t('landing.terms')}</a>
            <a href="/data-deletion" className="hover:text-foreground">{t('landing.dataDeletion')}</a>
          </nav>
        </div>
      </footer>
    </div>
  )
}
