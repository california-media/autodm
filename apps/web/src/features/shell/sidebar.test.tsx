import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import en from '../../i18n/locales/en.json'
import { renderWithRouter } from '../../test-utils.tsx'
import { SidebarNav } from './SidebarNav.tsx'

const ORDER = [
  en.nav.overview,
  en.nav.automations,
  en.nav.aiAgent,
  en.nav.inbox,
  en.nav.contacts,
  en.nav.analytics,
  en.nav.accounts,
  en.nav.knowledge,
  en.nav.team,
  en.nav.billing,
  en.nav.settings,
]

describe('SidebarNav', () => {
  it('lists every section in the order from the spec', async () => {
    await renderWithRouter(<SidebarNav slug="maya" />)
    const nav = screen.getByRole('navigation', { name: en.nav.label })
    const labels = within(nav)
      .getAllByRole('listitem')
      .map((li) => ORDER.find((label) => li.textContent?.includes(label)))
    expect(labels).toEqual(ORDER)
  })

  it('links the live sections to this workspace', async () => {
    await renderWithRouter(<SidebarNav slug="maya" />)
    expect(screen.getByRole('link', { name: en.nav.overview })).toHaveAttribute('href', '/w/maya')
    expect(screen.getByRole('link', { name: en.nav.accounts })).toHaveAttribute('href', '/w/maya/accounts')
    expect(screen.getByRole('link', { name: en.nav.settings })).toHaveAttribute('href', '/w/maya/settings')
    expect(screen.getByRole('link', { name: en.nav.automations })).toHaveAttribute('href', '/w/maya/automations')
  })

  it('shows later sections as "Soon" without making them clickable', async () => {
    await renderWithRouter(<SidebarNav slug="maya" />)
    for (const label of [en.nav.inbox, en.nav.aiAgent, en.nav.billing]) {
      expect(screen.queryByRole('link', { name: new RegExp(label) })).toBeNull()
      const item = screen.getByText(label).closest('[aria-disabled="true"]')
      expect(item).not.toBeNull()
      expect(item?.textContent).toContain(en.common.soon)
    }
  })
})
