import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import en from '../../i18n/locales/en.json'
import { renderWithI18n } from '../../test-utils.tsx'
import { ConnectStep } from './ConnectStep.tsx'
import { MockConsent } from './MockConsent.tsx'
import { WorkspaceStep } from './WorkspaceStep.tsx'

const client = vi.hoisted(() => ({ organization: { create: vi.fn() } }))
vi.mock('../../lib/auth-client.ts', () => ({ authClient: client }))
const nav = vi.hoisted(() => ({ goTo: vi.fn() }))
vi.mock('../../lib/navigate.ts', () => nav)

const fetchMock = vi.fn<typeof fetch>()
beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

describe('WorkspaceStep', () => {
  it('creates the workspace with a slug from the name and the chosen time zone', async () => {
    client.organization.create.mockResolvedValue({ data: { id: '1', slug: 'maya-bakes' }, error: null })
    const onCreated = vi.fn()
    const user = userEvent.setup()
    renderWithI18n(<WorkspaceStep onCreated={onCreated} defaultTimeZone="Asia/Dubai" />)
    await user.type(screen.getByLabelText(en.onboarding.workspace.name), 'Maya Bakes')
    expect(screen.getByLabelText(en.onboarding.workspace.timezone)).toHaveValue('Asia/Dubai')
    await user.click(screen.getByRole('button', { name: en.onboarding.workspace.submit }))
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith('maya-bakes'))
    expect(client.organization.create).toHaveBeenCalledWith({ name: 'Maya Bakes', slug: 'maya-bakes', timezone: 'Asia/Dubai' })
  })

  it('retries once with a different address when the slug is taken', async () => {
    client.organization.create
      .mockResolvedValueOnce({ data: null, error: { status: 400, code: 'ORGANIZATION_ALREADY_EXISTS' } })
      .mockResolvedValueOnce({ data: { id: '2', slug: 'maya-bakes-x1y2' }, error: null })
    const onCreated = vi.fn()
    const user = userEvent.setup()
    renderWithI18n(<WorkspaceStep onCreated={onCreated} defaultTimeZone="UTC" />)
    await user.type(screen.getByLabelText(en.onboarding.workspace.name), 'Maya Bakes')
    await user.click(screen.getByRole('button', { name: en.onboarding.workspace.submit }))
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith('maya-bakes-x1y2'))
    expect(client.organization.create.mock.calls[1]?.[0].slug).toMatch(/^maya-bakes-[a-z0-9]{4}$/)
  })
})

describe('ConnectStep', () => {
  const providers = [
    { id: 'instagram' as const, name: 'Instagram', available: false, reason: 'Available soon' },
    { id: 'mock' as const, name: 'Test Instagram (practice account)', available: true, reason: null },
  ]

  it('shows unavailable platforms with their reason and no button', () => {
    renderWithI18n(<ConnectStep slug="maya" providers={providers} onSkip={vi.fn()} />)
    expect(screen.getByText('Available soon')).toBeVisible()
    expect(screen.getAllByRole('button', { name: en.onboarding.connect.connect })).toHaveLength(1)
  })

  it('starts the connection and leaves for the consent page', async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ url: 'https://app.test/oauth/mock?state=S' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    )
    const user = userEvent.setup()
    renderWithI18n(<ConnectStep slug="maya" providers={providers} onSkip={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: en.onboarding.connect.connect }))
    await waitFor(() => expect(nav.goTo).toHaveBeenCalledWith('https://app.test/oauth/mock?state=S'))
    const [url, init] = fetchMock.mock.calls[0] ?? []
    expect(url).toBe('https://api.test/v1/w/maya/accounts/connect')
    expect(init?.body).toBe(JSON.stringify({ provider: 'mock' }))
  })
})

describe('ConnectStep test link (option C)', () => {
  it('connects Instagram with Instagram Login when the page address ends with ?via=instagram', async () => {
    window.history.replaceState(null, '', '/w/maya/accounts?via=instagram')
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ url: 'https://www.instagram.com/oauth/authorize?state=S' }), { status: 200, headers: { 'content-type': 'application/json' } }),
    )
    const user = userEvent.setup()
    const instagramOnly = [{ id: 'instagram' as const, name: 'Instagram', available: true, reason: null }]
    renderWithI18n(<ConnectStep slug="maya" providers={instagramOnly} onSkip={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: en.onboarding.connect.connect }))
    await waitFor(() => expect(nav.goTo).toHaveBeenCalledWith('https://www.instagram.com/oauth/authorize?state=S'))
    expect(fetchMock.mock.calls.at(-1)?.[1]?.body).toBe(JSON.stringify({ provider: 'instagram', via: 'instagram' }))
    window.history.replaceState(null, '', '/')
  })
})

describe('two ways to connect Instagram', () => {
  const both = [{ id: 'instagram' as const, name: 'Instagram', available: true, reason: null, logins: ['unified' as const, 'instagram' as const] }]
  const respond = () =>
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ url: 'https://example.test/login?state=S' }), { status: 200, headers: { 'content-type': 'application/json' } }))

  it('offers Instagram login (no Facebook Page) first, then Facebook login', async () => {
    renderWithI18n(<ConnectStep slug="maya" providers={both} onSkip={vi.fn()} />)
    const buttons = screen.getAllByRole('button', { name: /Connect with/ })
    expect(buttons.map((b) => b.textContent)).toEqual([en.onboarding.connect.withInstagram, en.onboarding.connect.withFacebook])
    expect(screen.getByText(en.onboarding.connect.instagramHint)).toBeVisible()
  })

  it('sends the login the person chose', async () => {
    respond()
    const user = userEvent.setup()
    renderWithI18n(<ConnectStep slug="maya" providers={both} onSkip={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: en.onboarding.connect.withInstagram }))
    await waitFor(() => expect(nav.goTo).toHaveBeenCalled())
    expect(fetchMock.mock.calls.at(-1)?.[1]?.body).toBe(JSON.stringify({ provider: 'instagram', via: 'instagram' }))
  })

  it('can still connect with Facebook', async () => {
    respond()
    const user = userEvent.setup()
    renderWithI18n(<ConnectStep slug="maya" providers={both} onSkip={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: en.onboarding.connect.withFacebook }))
    await waitFor(() => expect(nav.goTo).toHaveBeenCalled())
    expect(fetchMock.mock.calls.at(-1)?.[1]?.body).toBe(JSON.stringify({ provider: 'instagram', via: 'unified' }))
  })
})

describe('MockConsent', () => {
  const redirectUri = 'https://api.test/v1/oauth/mock/callback'

  it('sends the practice code back to AutoDM on Allow', async () => {
    const user = userEvent.setup()
    renderWithI18n(<MockConsent state="S1" redirectUri={redirectUri} />)
    await user.click(screen.getByRole('button', { name: en.mockConsent.allow }))
    expect(nav.goTo).toHaveBeenCalledWith(`${redirectUri}?code=mock_demo.creator&state=S1`)
  })

  it('reports a cancel', async () => {
    const user = userEvent.setup()
    renderWithI18n(<MockConsent state="S1" redirectUri={redirectUri} />)
    await user.click(screen.getByRole('button', { name: en.mockConsent.cancel }))
    expect(nav.goTo).toHaveBeenCalledWith(`${redirectUri}?error=access_denied&state=S1`)
  })

  it('validates the username', async () => {
    const user = userEvent.setup()
    renderWithI18n(<MockConsent state="S1" redirectUri={redirectUri} />)
    const field = screen.getByLabelText(en.mockConsent.username)
    await user.clear(field)
    await user.type(field, 'No Spaces!')
    await user.click(screen.getByRole('button', { name: en.mockConsent.allow }))
    expect(await screen.findByText(en.mockConsent.usernameInvalid)).toBeVisible()
    expect(nav.goTo).not.toHaveBeenCalled()
  })

  it('refuses to send people anywhere except the AutoDM callback', () => {
    renderWithI18n(<MockConsent state="S1" redirectUri="https://evil.test/steal" />)
    expect(screen.getByText(en.mockConsent.invalidLink)).toBeVisible()
    expect(screen.queryByRole('button', { name: en.mockConsent.allow })).toBeNull()
  })
})
