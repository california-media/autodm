import { sampleForm } from '@autodm/shared/testing'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import en from '../../i18n/locales/en.json'
import { renderWithRouter } from '../../test-utils.tsx'
import { AutomationEditor } from './AutomationEditor.tsx'
import { AutomationList } from './AutomationList.tsx'
import { AutomationTabs } from './AutomationTabs.tsx'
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

  it('offers two buttons for the follower check: Visit profile and I\'m following (2026-11-30)', async () => {
    const user = userEvent.setup()
    await renderWithRouter(<AutomationEditor slug="maya" canManage onCreated={() => {}} />)
    await user.click(await screen.findByRole('switch', { name: en.automations.editor.gate.toggle }))
    expect(screen.getByLabelText(en.automations.editor.gate.profileButton)).toHaveValue('Visit profile')
    expect(screen.getByLabelText(en.automations.editor.gate.button)).toHaveValue("I'm following ✅")
    const preview = screen.getByRole('region', { name: en.automations.preview.title })
    expect(within(preview).getByText('Visit profile')).toBeVisible()
    expect(within(preview).getAllByText("I'm following ✅").length).toBeGreaterThan(0)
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

describe('final review fixes', () => {
  const liveDetail = (form = sampleForm({ accountId: ACCOUNT })) => ({
    automation: { id: 'auto1', name: 'Price list', status: 'active', form, activeVersion: 1, stats: summary.stats, createdAt: summary.updatedAt, updatedAt: summary.updatedAt },
    hasUnpublishedChanges: false,
    overlaps: [],
  })
  const serve = (detail: unknown) =>
    fetchMock.mockImplementation(async (url, init) => {
      const path = String(url).replace('https://api.test', '')
      if (path === '/v1/w/maya/automations/auto1' && !init?.method) return json(detail)
      if (path === '/v1/w/maya/automations/auto1/runs') return json({ runs: [] })
      if (path === '/v1/w/maya/accounts') return json({ accounts: [account] })
      if (path === `/v1/w/maya/accounts/${ACCOUNT}`) return json(accountDetail)
      return new Response(null, { status: 204 })
    })

  it('keeps unsaved edits after pausing (final review I6)', async () => {
    const user = userEvent.setup()
    serve(liveDetail())
    await renderWithRouter(<AutomationEditor slug="maya" canManage automationId="auto1" />)
    const reply = await screen.findByLabelText('Reply 1')
    await user.clear(reply)
    await user.type(reply, 'New reply')
    await user.click(screen.getByRole('button', { name: en.automations.editor.pause }))
    await waitFor(() => expect(calls()).toContain('POST /v1/w/maya/automations/auto1/pause'))
    expect(screen.getByRole('button', { name: en.automations.editor.activateChanges })).toBeVisible()
    expect(screen.getByRole('button', { name: en.automations.editor.save })).toBeEnabled()
  })

  it('keeps unsaved edits when switching tabs (final review I6)', async () => {
    const user = userEvent.setup()
    serve(liveDetail())
    await renderWithRouter(<AutomationTabs slug="maya" canManage automationId="auto1" live practiceAccountId={undefined} />)
    await user.click(screen.getByRole('tab', { name: en.automations.tabs.edit }))
    const name = await screen.findByLabelText(en.automations.editor.name)
    await user.clear(name)
    await user.type(name, 'Renamed')
    await user.click(screen.getByRole('tab', { name: en.automations.tabs.runs }))
    await user.click(screen.getByRole('tab', { name: en.automations.tabs.edit }))
    expect(screen.getByLabelText(en.automations.editor.name)).toHaveValue('Renamed')
  })

  it('asks for an account when the saved one is gone (final review I5)', async () => {
    serve(liveDetail(sampleForm({ accountId: 'ffffffffffffffffffffffff' })))
    await renderWithRouter(<AutomationEditor slug="maya" canManage automationId="auto1" />)
    expect(await screen.findByLabelText(en.automations.editor.where.account)).toHaveValue('')
    expect(screen.getByRole('option', { name: en.automations.editor.where.chooseAccount })).toBeInTheDocument()
  })
})

describe('RunLog', () => {
  it('explains Instagram refusals in plain words (go-live)', async () => {
    fetchMock.mockImplementation(async () =>
      json({
        runs: [
          {
            id: 'r3',
            status: 'failed',
            error: 'not_approved',
            contact: { username: 'x' },
            comment: { text: 'PRICE' },
            createdAt: '2026-11-28T10:00:00.000Z',
            canRetry: false,
            log: [{ nodeId: 'private_reply', kind: 'private_reply', status: 'failed', reason: 'not_approved', text: 'Hi', at: '2026-11-28T10:00:00.000Z' }],
          },
        ],
      }),
    )
    await renderWithRouter(<RunLog slug="maya" automationId="auto1" />)
    expect(await screen.findByText(`Couldn't send: ${en.automations.runs.reasons.not_approved}`)).toBeVisible()
  })

  it("says a run stopped because Meta's hourly request limit was reached (live 2026-12-04)", async () => {
    fetchMock.mockImplementation(async () =>
      json({ runs: [{ id: 'r4', status: 'failed', error: 'meta_limit', contact: { username: 'x' }, comment: { text: 'Hi' }, createdAt: '2026-12-04T12:38:00.000Z', canRetry: true, log: [] }] }),
    )
    await renderWithRouter(<RunLog slug="maya" automationId="auto1" />)
    expect(await screen.findByText(`Stopped: ${en.automations.runs.reasons.meta_limit}`)).toBeVisible()
    expect(en.automations.runs.reasons.meta_limit).toMatch(/Meta/)
  })

  describe('sending a failed run again (live test 2026-11-30)', () => {
    const failed = {
      runs: [
        {
          id: 'r9',
          status: 'failed',
          error: 'messages_access_off',
          contact: { username: 'waqar' },
          comment: { text: 'PRICE' },
          createdAt: '2026-11-30T12:07:55.000Z',
          canRetry: true,
          log: [{ nodeId: 'private_reply', kind: 'private_reply', status: 'failed', reason: 'messages_access_off', text: 'Hi', at: '2026-11-30T12:07:55.000Z' }],
        },
      ],
    }

    it('lets a manager send it again', async () => {
      const user = userEvent.setup()
      fetchMock.mockImplementation(async (_url, init) => (init?.method === 'POST' ? json({ retried: true }) : json(failed)))
      await renderWithRouter(<RunLog slug="maya" automationId="auto1" canManage />)
      await user.click(await screen.findByRole('button', { name: en.automations.runs.retry }))
      await waitFor(() =>
        expect(fetchMock).toHaveBeenCalledWith('https://api.test/v1/w/maya/automations/auto1/runs/r9/retry', expect.objectContaining({ method: 'POST' })),
      )
    })

    it('hides Send again from members who cannot manage', async () => {
      fetchMock.mockImplementation(async () => json(failed))
      await renderWithRouter(<RunLog slug="maya" automationId="auto1" canManage={false} />)
      await screen.findByText(/@waqar/)
      expect(screen.queryByRole('button', { name: en.automations.runs.retry })).toBeNull()
    })
  })

  it('says why a run stopped (final review M1)', async () => {
    fetchMock.mockImplementation(async () =>
      json({ runs: [{ id: 'r2', status: 'failed', error: 'too_many_steps', contact: { username: 'x' }, comment: { text: 'PRICE' }, createdAt: '2026-11-28T10:00:00.000Z', canRetry: false, log: [] }] }),
    )
    await renderWithRouter(<RunLog slug="maya" automationId="auto1" />)
    expect(await screen.findByText('Stopped: it went around too many times')).toBeVisible()
  })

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
            canRetry: false,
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
