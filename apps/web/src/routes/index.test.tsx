import { createMemoryHistory } from '@tanstack/react-router'
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { AppProviders } from '../app-providers.tsx'
import en from '../i18n/locales/en.json'
import { createAppRouter } from '../router.tsx'

describe('home route', () => {
  it('shows the product headline', async () => {
    const router = createAppRouter({ history: createMemoryHistory({ initialEntries: ['/'] }) })
    render(<AppProviders router={router} />)
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent(en.landing.title)
  })

  it('shows a helpful not-found page for unknown addresses', async () => {
    const router = createAppRouter({ history: createMemoryHistory({ initialEntries: ['/nope'] }) })
    render(<AppProviders router={router} />)
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent(en.notFound.title)
  })
})
