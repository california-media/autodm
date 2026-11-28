import { createFileRoute } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

export const Route = createFileRoute('/')({
  component: Home,
})

function Home() {
  const { t } = useTranslation()
  return (
    <main className="mx-auto max-w-3xl px-6 py-24">
      <h1 className="text-4xl font-semibold tracking-tight">{t('landing.title')}</h1>
      <p className="mt-4 text-lg text-muted-foreground">{t('landing.subtitle')}</p>
    </main>
  )
}
