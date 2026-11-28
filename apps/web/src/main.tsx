import '@fontsource-variable/inter/opsz.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { AppProviders } from './app-providers.tsx'
import { setDocumentLocale } from './i18n/index.ts'
import { createAppRouter } from './router.tsx'
import './styles/app.css'

const root = document.getElementById('root')
if (!root) throw new Error('#root element missing from app.html')

setDocumentLocale(document.documentElement, 'en')
createRoot(root).render(
  <StrictMode>
    <AppProviders router={createAppRouter()} />
  </StrictMode>,
)
