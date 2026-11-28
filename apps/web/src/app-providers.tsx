import { QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { useState } from 'react'
import { I18nextProvider } from 'react-i18next'
import { initI18n } from './i18n/index.ts'
import type { AppRouter } from './router.tsx'
import { ThemeProvider } from './theme/ThemeProvider.tsx'

export function AppProviders({ router }: { router: AppRouter }) {
  const [i18n] = useState(() => initI18n())
  return (
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>
        <QueryClientProvider client={router.options.context.queryClient}>
          <RouterProvider router={router} />
        </QueryClientProvider>
      </ThemeProvider>
    </I18nextProvider>
  )
}
