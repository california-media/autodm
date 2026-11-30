import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import en from '../../i18n/locales/en.json'
import { renderWithRouter } from '../../test-utils.tsx'
import { ActivityLog } from './ActivityLog.tsx'
import { WorkspaceSettings } from './WorkspaceSettings.tsx'

const workspace = {
  id: 'w1',
  slug: 'maya',
  name: 'Maya Bakes',
  timezone: 'UTC',
  role: 'owner' as const,
  trial: { endsAt: '2026-12-12T00:00:00.000Z', daysLeft: 14, active: true },
  billing: false,
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

const fetchMock = vi.fn<typeof fetch>()
beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

describe('WorkspaceSettings', () => {
  it('saves only what changed', async () => {
    fetchMock.mockResolvedValue(json({ ...workspace, timezone: 'Asia/Dubai' }))
    const user = userEvent.setup()
    await renderWithRouter(<WorkspaceSettings workspace={workspace} />)
    const select = screen.getByLabelText(en.settings.workspace.timezone)
    expect(screen.getByRole('option', { name: 'Asia/Dubai' })).toBeInTheDocument()
    await user.selectOptions(select, 'Asia/Dubai')
    await user.click(screen.getByRole('button', { name: en.common.save }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ method: 'PATCH', body: JSON.stringify({ timezone: 'Asia/Dubai' }) })
    expect(await screen.findByText(en.common.saved)).toBeVisible()
  })

  it("keeps a stored time zone selectable even if this browser's list names it differently (final review #1)", async () => {
    await renderWithRouter(<WorkspaceSettings workspace={{ ...workspace, timezone: 'Asia/Kolkata' }} />)
    expect(screen.getByLabelText(en.settings.workspace.timezone)).toHaveValue('Asia/Kolkata')
  })

  it('is read-only for agents', async () => {
    await renderWithRouter(<WorkspaceSettings workspace={{ ...workspace, role: 'member' }} />)
    expect(screen.getByLabelText(en.settings.workspace.name)).toBeDisabled()
    expect(screen.queryByRole('button', { name: en.common.save })).toBeNull()
    expect(screen.getByText(en.settings.workspace.readOnly)).toBeVisible()
  })
})

describe('ActivityLog', () => {
  const entry = (id: string, action: string, meta: Record<string, unknown> = {}) => ({
    id,
    action,
    actor: { id: 'u1', name: 'Ana' },
    target: null,
    meta,
    createdAt: '2026-11-28T10:00:00.000Z',
  })

  it('describes each change in a sentence and loads older entries', async () => {
    fetchMock
      .mockResolvedValueOnce(json({ items: [entry('e2', 'account.connected', { username: 'maya.bakes' })], nextBefore: 'e2' }))
      .mockResolvedValueOnce(json({ items: [entry('e1', 'workspace.created')], nextBefore: null }))
    const user = userEvent.setup()
    await renderWithRouter(<ActivityLog slug="maya" />)
    expect(await screen.findByText('Ana connected @maya.bakes')).toBeVisible()
    await user.click(screen.getByRole('button', { name: en.settings.activity.loadMore }))
    expect(await screen.findByText('Ana created the workspace')).toBeVisible()
    expect(String(fetchMock.mock.calls[1]?.[0])).toBe('https://api.test/v1/w/maya/audit?before=e2')
    expect(screen.queryByRole('button', { name: en.settings.activity.loadMore })).toBeNull()
  })
})
