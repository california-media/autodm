import { connectStartResponseSchema } from '@autodm/shared'
import type { ProviderCatalog } from '@autodm/shared'
import { AtSign } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../components/ui/button.tsx'
import { apiFetch } from '../../lib/api.ts'
import { goTo } from '../../lib/navigate.ts'
import { FormError } from '../auth/FormError.tsx'
import { connectRequestBody } from '../accounts/connect-request.ts'

type Provider = ProviderCatalog['providers'][number]
type Login = 'unified' | 'instagram'

/** Lists platforms; available ones start the OAuth flow, the rest say why they can't yet. */
export function ProviderList({ slug, providers }: { slug: string; providers: Provider[] }) {
  const { t } = useTranslation()
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const connect = async (provider: Provider['id'], via?: Login) => {
    setBusy(via ? `${provider}:${via}` : provider)
    setError(null)
    try {
      const { url } = await apiFetch(`/v1/w/${slug}/accounts/connect`, connectStartResponseSchema, {
        method: 'POST',
        body: connectRequestBody(provider, window.location.search, via),
      })
      goTo(url)
    } catch {
      setBusy(null)
      setError(t('common.errorGeneric'))
    }
  }

  return (
    <div className="grid gap-3">
      <ul className="grid gap-2">
        {providers.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-3 rounded-lg border bg-card px-4 py-3">
            <span className="grid size-9 place-items-center rounded-lg bg-accent text-primary">
              <AtSign className="size-4" aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{p.name}</p>
              {!p.available ? <p className="text-xs text-muted-foreground">{p.reason ?? t('onboarding.connect.unavailable')}</p> : null}
              {p.available && p.logins ? <p className="text-xs text-muted-foreground">{t('onboarding.connect.instagramHint')}</p> : null}
            </div>
            {p.available && p.logins ? (
              // Two ways to log in: Instagram's own (no Facebook Page) first, then Facebook's.
              <div className="flex basis-full flex-wrap gap-2 sm:basis-auto sm:justify-end">
                {(['instagram', 'unified'] as const)
                  .filter((login) => p.logins?.includes(login))
                  .map((login) => (
                    <Button
                      key={login}
                      size="sm"
                      variant={login === 'instagram' ? 'default' : 'outline'}
                      loading={busy === `${p.id}:${login}`}
                      disabled={busy !== null}
                      onClick={() => void connect(p.id, login)}
                    >
                      {t(login === 'instagram' ? 'onboarding.connect.withInstagram' : 'onboarding.connect.withFacebook')}
                    </Button>
                  ))}
              </div>
            ) : p.available ? (
              <Button size="sm" loading={busy === p.id} disabled={busy !== null} onClick={() => void connect(p.id)}>
                {t('onboarding.connect.connect')}
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      <FormError message={error} />
    </div>
  )
}

export function ConnectStep({ slug, providers, onSkip }: { slug: string; providers: Provider[]; onSkip: () => void }) {
  const { t } = useTranslation()
  return (
    <div className="grid gap-6">
      <ProviderList slug={slug} providers={providers} />
      <Button variant="ghost" onClick={onSkip}>
        {t('onboarding.connect.skip')}
      </Button>
    </div>
  )
}
