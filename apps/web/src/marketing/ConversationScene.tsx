import { CheckCheck, Clapperboard } from 'lucide-react'
import type { CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'

const delay = (ms: number): CSSProperties => ({ animationDelay: `${ms}ms` })

function Avatar({ initial, brand = false }: { initial: string; brand?: boolean }) {
  return (
    <span
      aria-hidden
      className={
        brand
          ? 'grid size-8 shrink-0 place-items-center rounded-full bg-primary text-xs font-semibold text-primary-foreground'
          : 'grid size-8 shrink-0 place-items-center rounded-full bg-accent text-xs font-semibold text-accent-foreground'
      }
    >
      {initial}
    </span>
  )
}

/** The hero: a comment becoming a public reply and a private message. Pure markup + CSS, no JS. */
export function ConversationScene() {
  const { t } = useTranslation()
  const commenter = t('landing.scene.commenter')
  const account = t('landing.scene.account')

  return (
    <figure aria-label={t('landing.scene.label')} className="relative mx-auto w-full max-w-md md:me-0">
      <div className="rounded-xl border bg-card p-5 shadow-[0_1px_2px_oklch(0.245_0.045_270/0.06),0_12px_32px_-12px_oklch(0.245_0.045_270/0.14)] sm:p-6">
        <p className="flex items-center gap-2 text-[0.8125rem] text-muted-foreground">
          <Clapperboard className="size-4" aria-hidden />
          {t('landing.scene.post')}
        </p>

        <div className="animate-bubble mt-5 flex items-start gap-3" style={delay(200)}>
          <Avatar initial={commenter.charAt(0).toUpperCase()} />
          <p className="pt-1.5 text-[0.9375rem] leading-snug">
            <span className="font-semibold">{commenter}</span> {t('landing.scene.comment')}
          </p>
        </div>

        <div className="animate-bubble mt-4 ms-11 flex items-start gap-3" style={delay(1000)}>
          <Avatar initial={account.charAt(0).toUpperCase()} brand />
          <p className="pt-1.5 text-[0.9375rem] leading-snug">
            <span className="font-semibold">{account}</span> {t('landing.scene.reply')}
          </p>
        </div>
      </div>

      <div className="animate-bubble relative -mt-3 ms-auto -me-2 w-[86%] sm:-me-6" style={delay(1900)}>
        <div className="rounded-bubble rounded-ee-md bg-primary px-4 py-3.5 text-primary-foreground shadow-[0_14px_30px_-14px_var(--color-primary)]">
          <p className="text-[0.9375rem] leading-snug">{t('landing.scene.dm')}</p>
          <span className="mt-3 inline-flex rounded-full bg-primary-foreground/15 px-3 py-1 text-xs font-medium">
            {t('landing.scene.link')}
          </span>
        </div>
        <p className="mt-2 flex items-center justify-end gap-1.5 text-xs text-muted-foreground">
          <CheckCheck className="size-3.5 text-success" aria-hidden />
          {t('landing.scene.sent')}
        </p>
      </div>
    </figure>
  )
}
