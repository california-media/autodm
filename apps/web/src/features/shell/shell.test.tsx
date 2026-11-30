import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { renderWithRouter } from '../../test-utils.tsx'
import { ThemeProvider } from '../../theme/ThemeProvider.tsx'
import { AppShell } from './AppShell.tsx'

const workspace = {
  id: 'w1',
  slug: 'maya',
  name: 'Maya Bakes',
  timezone: 'Asia/Dubai',
  role: 'owner' as const,
  trial: { endsAt: '2026-11-01T00:00:00.000Z', daysLeft: 0, active: false },
}

describe('AppShell trial display', () => {
  it('shows no trial countdown or banner while billing is off (go-live)', async () => {
    await renderWithRouter(
      <ThemeProvider>
        <AppShell workspace={{ ...workspace, billing: false }}>
          <p>content</p>
        </AppShell>
      </ThemeProvider>,
    )
    expect(screen.getByText('content')).toBeVisible()
    expect(screen.queryByText(/trial/i)).toBeNull()
  })

  it('shows the trial once billing is on', async () => {
    await renderWithRouter(
      <ThemeProvider>
        <AppShell workspace={{ ...workspace, billing: true }}>
          <p>content</p>
        </AppShell>
      </ThemeProvider>,
    )
    expect(screen.getAllByText(/trial/i).length).toBeGreaterThan(0)
  })
})
