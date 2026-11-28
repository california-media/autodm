import { render } from '@testing-library/react'
import type { ReactElement } from 'react'
import { I18nextProvider } from 'react-i18next'
import { initI18n } from './i18n/index.ts'

/** Renders with the English catalog, like the app does. */
export function renderWithI18n(ui: ReactElement) {
  const i18n = initI18n()
  return render(<I18nextProvider i18n={i18n}>{ui}</I18nextProvider>)
}
