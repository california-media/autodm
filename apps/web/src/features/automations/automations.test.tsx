import { sampleForm } from '@autodm/shared/testing'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import en from '../../i18n/locales/en.json'
import { renderWithRouter } from '../../test-utils.tsx'
import { AutomationEditor } from './AutomationEditor.tsx'
import { AutomationList } from './AutomationList.tsx'
import { RunLog } from './RunLog.tsx'

const ACCOUNT = '0123456789abcdef01234567'
const account = { id: ACCOUNT, provider: 'mock', username: 'maya.bakes', displayName: 'maya.bakes', avatarUrl: null, status: 'active', connectedAt: '2026-11-28T10:00:00.000Z', capabilities: ['private_reply'] }
const summary = {
  id: 'auto1',
  name: 'Price list',
  status: 'active',
  accountId: ACCOUNT,
  account: { username: 'maya.bakes', practice: true },
  trigger: { anyComment: false, keywords: ['PRICE'], posts: 'all' },
  hasUnpublishedChanges: false,
  stats: { runs: 3, completed: 3, skipped: 0, failed: 0 },
  updatedAt: '2026-11-28T10:00:00.000Z',
}
const accountDetail = {
  account,
  practice: true,
  posts: [{ id: 'p1', providerPostId: 'mock_post_1', kind: 'reel', caption: 'New cupcake flavours 🧁', thumbnailUrl: null, permalink: null, postedAt: '2026-11-27T10:00:00.000Z' }],
  comments: [],
  outbox: [],
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const fetchMock = vi.fn<typeof fetch>()
const calls = () => fetchMock.mock.calls.map(([url, init]) => `${init?.method ?? 'GET'} ${String(url).replace('https://api.test', '')}`)

beforeEach(() => {
  fetchMock.mockReset()
  fetchMock.mockImplementation(async (url, init) => {
    const path = String(url).replace('https://api.test', '')
    const method = init?.method ?? 'GET'
    if (method === 'GET' && path === '/v1/w/maya/automations') return json({ automations: [summary] })
    if (method === 'GET' && path === '/v1/w/maya/accounts') return json({ accounts: [account] })
    if (method === 'GET' && path === `/v1/w/maya/accounts/${ACCOUNT}`) return json(accountDetail)
    if (method === 'POST' && path === '/v1/w/maya/automations') return json({ id: 'new1' }, 201)
    if (method === 'POST' && path.endsWith('/duplicate')) return json({ id: 'copy1' }, 201)
    return new Response(null, { status: 204 })
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

describe('AutomationList', () => {
  it('describes each automation in plain words', async () => {
    await renderWithRouter(<AutomationList slug="maya" canManage />)
    const row = (await screen.findByText('Price list')).closest('li') as HTMLElement
    expect(within(row).getByText(en.automations.status.active)).toBeVisible()
    expect(within(row).getByText('Comments containing PRICE on any post')).toBeVisible()
    expect(within(row).getByText('@maya.bakes')).toBeVisible()
    expect(within(row).getByText('3 runs')).toBeVisible()
  })

  it('pauses, duplicates and deletes (after confirming)', async () => {
    const user = userEvent.setup()
    await renderWithRouter(<AutomationList slug="maya" canManage />)
    await user.click(await screen.findByRole('button', { name: en.automations.actions.pause }))
    await waitFor(() => expect(calls()).toContain('POST /v1/w/maya/automations/auto1/pause'))

    await user.click(screen.getByRole('button', { name: 'More actions for Price list' }))
    await user.click(await screen.findByRole('menuitem', { name: en.automations.actions.duplicate }))
    await waitFor(() => expect(calls()).toContain('POST /v1/w/maya/automations/auto1/duplicate'))

    await user.click(screen.getByRole('button', { name: 'More actions for Price list' }))
    await user.click(await screen.findByRole('menuitem', { name: en.automations.actions.delete }))
    expect(calls()).not.toContain('DELETE /v1/w/maya/automations/auto1')
    await user.click(await screen.findByRole('button', { name: en.automations.deleteDialog.confirm }))
    await waitFor(() => expect(calls()).toContain('DELETE /v1/w/maya/automations/auto1'))
  })

  it('invites you to create the first one', async () => {
    fetchMock.mockImplementation(async () => json({ automations: [] }))
    await renderWithRouter(<AutomationList slug="maya" canManage />)
    expect(await screen.findByText(en.automations.empty.title)).toBeVisible()
  })
})

describe('AutomationEditor', () => {
  it('needs at least one action', async () => {
    const user = userEvent.setup()
    await renderWithRouter(<AutomationEditor slug="maya" canManage onCreated={() => {}} />)
    await user.click(await screen.findByRole('switch', { name: en.automations.editor.public.toggle }))
    await user.click(screen.getByRole('switch', { name: en.automations.editor.dm.toggle }))
    await user.click(screen.getByRole('button', { name: en.automations.editor.create }))
    expect(await screen.findByText('Turn on a public reply or a private message')).toBeVisible()
    expect(calls()).not.toContain('POST /v1/w/maya/automations')
  })

  it('needs the private message for the follower check', async () => {
    const user = userEvent.setup()
    await renderWithRouter(<AutomationEditor slug="maya" canManage onCreated={() => {}} />)
    await user.click(await screen.findByRole('switch', { name: en.automations.editor.dm.toggle }))
    await user.click(screen.getByRole('switch', { name: en.automations.editor.gate.toggle }))
    await user.click(screen.getByRole('button', { name: en.automations.editor.create }))
    expect(await screen.findByText('The follower check needs a private message to send')).toBeVisible()
  })

  it('creates a draft from the words and replies you enter', async () => {
    const user = userEvent.setup()
    const onCreated = vi.fn()
    await renderWithRouter(<AutomationEditor slug="maya" canManage onCreated={onCreated} />)
    const words = await screen.findByLabelText(en.automations.editor.when.words)
    await user.type(words, 'LINK{Enter}')
    await user.click(screen.getByRole('button', { name: en.automations.editor.create }))
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith('new1'))
    const post = fetchMock.mock.calls.find(([url, init]) => String(url).endsWith('/v1/w/maya/automations') && init?.method === 'POST')
    const body = JSON.parse(String(post?.[1]?.body)) as typeof summary & { keywords: { include: string[] }; accountId: string }
    expect(body.accountId).toBe(ACCOUNT)
    expect(body.keywords.include).toEqual(['PRICE', 'LINK'])
  })

  it('opens an existing automation and turns on its changes', async () => {
    const user = userEvent.setup()
    fetchMock.mockImplementation(async (url, init) => {
      const path = String(url).replace('https://api.test', '')
      if (path === '/v1/w/maya/automations/auto1' && !init?.method) {
        return json({
          automation: { id: 'auto1', name: 'Price list', status: 'active', form: sampleForm({ accountId: ACCOUNT }), activeVersion: 1, stats: summary.stats, createdAt: summary.updatedAt, updatedAt: summary.updatedAt },
          hasUnpublishedChanges: true,
          overlaps: ['Older prices'],
        })
      }
      if (path === '/v1/w/maya/accounts') return json({ accounts: [account] })
      if (path === `/v1/w/maya/accounts/${ACCOUNT}`) return json(accountDetail)
      if (path.endsWith('/activate')) return json({ version: 2 })
      return new Response(null, { status: 204 })
    })
    await renderWithRouter(<AutomationEditor slug="maya" canManage automationId="auto1" />)
    expect(await screen.findByText(/Older prices/)).toBeVisible()
    await user.click(screen.getByRole('button', { name: en.automations.editor.activateChanges }))
    await waitFor(() => expect(calls()).toEqual(expect.arrayContaining(['PUT /v1/w/maya/automations/auto1', 'POST /v1/w/maya/automations/auto1/activate'])))
  })
})

describe('RunLog', () => {
  it('tells the story of each run in plain sentences', async () => {
    fetchMock.mockImplementation(async () =>
      json({
        runs: [
          {
            id: 'r1',
            status: 'completed',
            error: null,
            contact: { username: 'happy.customer' },
            comment: { text: 'PRICE please' },
            createdAt: '2026-11-28T10:00:00.000Z',
            log: [
              { nodeId: 'public_reply', kind: 'public_reply', status: 'sent', text: 'Sent you a DM 💌', at: '2026-11-28T10:00:00.000Z' },
              { nodeId: 'private_reply', kind: 'private_reply', status: 'skipped_policy', reason: 'comment_too_old', text: 'Here', at: '2026-11-28T10:00:00.000Z' },
              { nodeId: 'follow_check', kind: 'follow_check', status: 'done', result: 'unknown', reason: 'follow_status_unavailable', at: '2026-11-28T10:00:00.000Z' },
              { nodeId: 'end', kind: 'end', status: 'done', at: '2026-11-28T10:00:00.000Z' },
            ],
          },
        ],
      }),
    )
    await renderWithRouter(<RunLog slug="maya" automationId="auto1" />)
    expect(await screen.findByText('Replied publicly: Sent you a DM 💌')).toBeVisible()
    expect(screen.getByText('Skipped: the comment is older than 7 days')).toBeVisible()
    expect(screen.getByText(en.automations.runs.steps.follow_check.unknown)).toBeVisible()
    expect(screen.getByText(en.automations.runs.status.completed)).toBeVisible()
    expect(screen.getByText(/@happy\.customer/)).toBeVisible()
  })
})
