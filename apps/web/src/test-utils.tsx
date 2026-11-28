import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider, createMemoryHistory, createRootRoute, createRouter } from '@tanstack/react-router'
import { render } from '@testing-library/react'
import type { ReactElement } from 'react'
import { I18nextProvider } from 'react-i18next'
import { initI18n } from './i18n/index.ts'

/** Renders with the English catalog, like the app does. */
export function renderWithI18n(ui: ReactElement) {
  const i18n = initI18n()
  return render(<I18nextProvider i18n={i18n}>{ui}</I18nextProvider>)
}

/** Renders inside a throwaway router (for components with <Link>) plus i18n and React Query. */
export async function renderWithRouter(ui: ReactElement, path = '/') {
  const root = createRootRoute({ component: () => ui })
  const router = createRouter({ routeTree: root, history: createMemoryHistory({ initialEntries: [path] }) })
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const i18n = initI18n()
  await router.load()
  return render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router as never} />
      </QueryClientProvider>
    </I18nextProvider>,
  )
}
