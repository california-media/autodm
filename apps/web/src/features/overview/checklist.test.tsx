import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import en from '../../i18n/locales/en.json'
import { renderWithRouter } from '../../test-utils.tsx'
import { SetupChecklist } from './SetupChecklist.tsx'

const none = { accountConnected: false, automationCreated: false, automationTested: false, automationActive: false }

describe('SetupChecklist', () => {
  it('starts with a link to connect Instagram', async () => {
    await renderWithRouter(<SetupChecklist slug="maya" checklist={none} />)
    expect(screen.getByRole('link', { name: en.overview.setup.steps.connect.action })).toHaveAttribute('href', '/w/maya/accounts')
    expect(screen.getByText('0 of 4 done')).toBeVisible()
  })

  it('marks a finished step as done', async () => {
    await renderWithRouter(<SetupChecklist slug="maya" checklist={{ ...none, accountConnected: true }} />)
    expect(screen.queryByRole('link', { name: en.overview.setup.steps.connect.action })).toBeNull()
    expect(screen.getByText('1 of 4 done')).toBeVisible()
    expect(screen.getAllByText(en.overview.setup.done).length).toBeGreaterThan(0)
  })

  it('offers the next step once the one before it is done', async () => {
    await renderWithRouter(<SetupChecklist slug="maya" checklist={{ ...none, accountConnected: true }} />)
    expect(screen.getByRole('link', { name: en.overview.setup.steps.create.action })).toHaveAttribute('href', '/w/maya/automations/new')
    expect(screen.queryByRole('link', { name: en.overview.setup.steps.test.action })).toBeNull()
    expect(screen.queryByText('Coming soon')).toBeNull()
  })

  it('sends testing and turning on to the automations page', async () => {
    await renderWithRouter(<SetupChecklist slug="maya" checklist={{ ...none, accountConnected: true, automationCreated: true }} />)
    expect(screen.getByRole('link', { name: en.overview.setup.steps.test.action })).toHaveAttribute('href', '/w/maya/automations')
  })
})
