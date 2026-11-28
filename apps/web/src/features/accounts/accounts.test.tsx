import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import en from '../../i18n/locales/en.json'
import { renderWithRouter } from '../../test-utils.tsx'
import { AccountsPanel } from './AccountsPanel.tsx'

const account = {
  id: 'a1',
  provider: 'mock',
  username: 'maya.bakes',
  displayName: 'Maya Bakes',
  avatarUrl: null,
  status: 'active',
  connectedAt: '2026-11-28T10:00:00.000Z',
  capabilities: ['private_reply', 'public_comment_reply'],
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

const fetchMock = vi.fn<typeof fetch>()
beforeEach(() => {
  fetchMock.mockReset()
  fetchMock.mockImplementation(async (url, init) => {
    if (init?.method === 'DELETE') return new Response(null, { status: 204 })
    if (String(url).endsWith('/accounts')) return json({ accounts: [account] })
    return json({ providers: [] })
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

describe('AccountsPanel', () => {
  it('shows each account with its status and plain-language abilities', async () => {
    await renderWithRouter(<AccountsPanel slug="maya" canManage />)
    expect(await screen.findByText('@maya.bakes')).toBeVisible()
    expect(screen.getByText(en.accounts.status.active)).toBeVisible()
    expect(screen.getByText(en.capabilities.private_reply)).toBeInTheDocument()
  })

  it('asks before disconnecting, naming the account', async () => {
    const user = userEvent.setup()
    await renderWithRouter(<AccountsPanel slug="maya" canManage />)
    await user.click(await screen.findByRole('button', { name: en.accounts.disconnect }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('Disconnect @maya.bakes?')
    await user.click(within(dialog).getByRole('button', { name: en.accounts.disconnectConfirm }))
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith('https://api.test/v1/w/maya/accounts/a1', expect.objectContaining({ method: 'DELETE' })),
    )
  })

  it('is read-only for agents', async () => {
    await renderWithRouter(<AccountsPanel slug="maya" canManage={false} />)
    expect(await screen.findByText('@maya.bakes')).toBeVisible()
    expect(screen.queryByRole('button', { name: en.accounts.disconnect })).toBeNull()
    expect(screen.queryByRole('button', { name: en.accounts.add })).toBeNull()
    expect(screen.getByText(en.accounts.readOnly)).toBeVisible()
  })

  it('invites connecting when there are no accounts', async () => {
    fetchMock.mockImplementation(async () => json({ accounts: [] }))
    await renderWithRouter(<AccountsPanel slug="maya" canManage />)
    expect(await screen.findByText(en.accounts.empty)).toBeVisible()
  })
})
