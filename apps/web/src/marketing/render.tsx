import type { i18n as I18n } from 'i18next'
import { renderToString } from 'react-dom/server'
import { I18nextProvider } from 'react-i18next'
import { initI18n } from '../i18n/index.ts'
import { DATA_DELETION_META, DataDeletionPage } from './pages/DataDeletionPage.tsx'
import { LandingPage } from './pages/LandingPage.tsx'
import { PRIVACY_META, PrivacyPage } from './pages/PrivacyPage.tsx'
import { TERMS_META, TermsPage } from './pages/TermsPage.tsx'
import type { MarketingPath } from './paths.ts'

export { MARKETING_PATHS } from './paths.ts'

interface PageEntry {
  component: () => React.JSX.Element
  meta: (i18n: I18n) => { title: string; description: string }
}

const PAGES: Record<MarketingPath, PageEntry> = {
  '/': { component: LandingPage, meta: (i18n) => ({ title: i18n.t('landing.metaTitle'), description: i18n.t('landing.subtitle') }) },
  // Legal documents are English legal text, not UI copy; translations would be separate legal documents.
  '/privacy': { component: PrivacyPage, meta: () => PRIVACY_META },
  '/terms': { component: TermsPage, meta: () => TERMS_META },
  '/data-deletion': { component: DataDeletionPage, meta: () => DATA_DELETION_META },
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
  return { html, ...page.meta(i18n) }
}
