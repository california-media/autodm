import { CONNECT_RESULTS } from '@autodm/shared'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import en from '../../i18n/locales/en.json'
import { renderWithRouter } from '../../test-utils.tsx'
import { AccountsPanel, ConnectResultAlert } from './AccountsPanel.tsx'

const account = {
  id: 'a1',
  provider: 'mock',
  username: 'maya.bakes',
  displayName: 'Maya Bakes',
  avatarUrl: null,
  status: 'active',
  connectedAt: '2026-11-28T10:00:00.000Z',
  capabilities: ['private_reply', 'public_comment_reply'],
  login: null,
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

const nav = vi.hoisted(() => ({ goTo: vi.fn() }))
vi.mock('../../lib/navigate.ts', () => nav)

describe('AccountsPanel', () => {
  it('offers Reconnect for an account whose access expired', async () => {
    fetchMock.mockImplementation(async (url, init) => {
      if (init?.method === 'POST') return json({ url: 'https://app.test/oauth/mock?state=S' })
      return json({ accounts: [{ ...account, status: 'expired' }] })
    })
    const user = userEvent.setup()
    await renderWithRouter(<AccountsPanel slug="maya" canManage />)
    expect(await screen.findByText(en.accounts.status.expired)).toBeVisible()
    await user.click(screen.getByRole('button', { name: en.accounts.reconnect }))
    await waitFor(() => expect(nav.goTo).toHaveBeenCalledWith('https://app.test/oauth/mock?state=S'))
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')
    expect(post?.[1]?.body).toBe(JSON.stringify({ provider: 'mock' }))
  })

  it('reconnects an Instagram account with the login it was connected with (2026-12-04)', async () => {
    fetchMock.mockImplementation(async (url, init) => {
      if (init?.method === 'POST') return json({ url: 'https://www.instagram.com/oauth/authorize?state=S' })
      return json({ accounts: [{ ...account, provider: 'instagram', status: 'expired', login: 'instagram' }] })
    })
    const user = userEvent.setup()
    await renderWithRouter(<AccountsPanel slug="maya" canManage />)
    await user.click(await screen.findByRole('button', { name: en.accounts.reconnect }))
    await waitFor(() => expect(nav.goTo).toHaveBeenCalledWith('https://www.instagram.com/oauth/authorize?state=S'))
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')
    expect(post?.[1]?.body).toBe(JSON.stringify({ provider: 'instagram', via: 'instagram' }))
  })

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

describe('ConnectResultAlert', () => {
  it('has a plain message for every connect result', () => {
    for (const result of CONNECT_RESULTS) expect(en.accounts.result).toHaveProperty(result)
  })

  it('tells the owner how to switch a personal Instagram account to professional (2026-12-04)', async () => {
    await renderWithRouter(<ConnectResultAlert result="not_professional" />)
    expect(
      await screen.findByText(
        'This Instagram account is a personal account. In Instagram, go to Settings → Account type and tools → Switch to professional account (Business or Creator), then connect again.',
      ),
    ).toBeVisible()
  })
})
