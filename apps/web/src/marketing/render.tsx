import { renderToString } from 'react-dom/server'
import { I18nextProvider } from 'react-i18next'
import { initI18n } from '../i18n/index.ts'
import { LandingPage } from './pages/LandingPage.tsx'
import type { MarketingPath } from './paths.ts'

export { MARKETING_PATHS } from './paths.ts'

const PAGES: Record<MarketingPath, { component: () => React.JSX.Element; titleKey: 'landing.metaTitle'; descriptionKey: 'landing.subtitle' }> = {
  '/': { component: LandingPage, titleKey: 'landing.metaTitle', descriptionKey: 'landing.subtitle' },
}

/** Build-time render of a marketing page to static HTML (no hydration; these pages need no JS). */
export function renderMarketingPage(path: MarketingPath): { html: string; title: string; description: string } {
  const i18n = initI18n('en')
  const page = PAGES[path]
  const Page = page.component
  const html = renderToString(
    <I18nextProvider i18n={i18n}>
      <Page />
    </I18nextProvider>,
  )
  return { html, title: i18n.t(page.titleKey), description: i18n.t(page.descriptionKey) }
}
