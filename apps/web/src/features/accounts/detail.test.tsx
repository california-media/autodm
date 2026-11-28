import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import en from '../../i18n/locales/en.json'
import { renderWithRouter } from '../../test-utils.tsx'
import { AccountDetail } from './AccountDetail.tsx'

const detail = {
  account: {
    id: 'a1',
    provider: 'mock',
    username: 'maya.bakes',
    displayName: 'maya.bakes',
    avatarUrl: null,
    status: 'active',
    connectedAt: '2026-11-28T10:00:00.000Z',
    capabilities: ['private_reply'],
  },
  practice: true,
  posts: [
    { id: 'p1', providerPostId: 'mock_post_1', kind: 'reel', caption: 'New cupcake flavours 🧁', thumbnailUrl: null, permalink: null, postedAt: '2026-11-27T10:00:00.000Z' },
  ],
  comments: [
    { id: 'c1', postId: 'mock_post_1', author: { username: 'happy.customer' }, text: 'Love these!', isOwn: false, createdAt: '2026-11-28T11:00:00.000Z' },
  ],
  outbox: [],
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const fetchMock = vi.fn<typeof fetch>()
beforeEach(() => {
  fetchMock.mockReset()
  fetchMock.mockImplementation(async (_url, init) => (init?.method === 'POST' ? json({ accepted: 1 }, 202) : json(detail)))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

describe('AccountDetail', () => {
  it('shows posts, recent comments and the empty practice outbox', async () => {
    await renderWithRouter(<AccountDetail slug="maya" accountId="a1" canManage />)
    const postsHeading = await screen.findByRole('heading', { name: en.accountDetail.posts.title })
    const postsSection = postsHeading.closest('section') as HTMLElement
    expect(within(postsSection).getByText('New cupcake flavours 🧁')).toBeVisible()
    expect(screen.getByText('Love these!')).toBeVisible()
    expect(screen.getByText('@happy.customer')).toBeVisible()
    expect(screen.getByText(en.accountDetail.outbox.empty)).toBeVisible()
  })

  it('sends a practice comment through AutoDM', async () => {
    const user = userEvent.setup()
    await renderWithRouter(<AccountDetail slug="maya" accountId="a1" canManage />)
    const text = await screen.findByLabelText(en.accountDetail.practice.text)
    await user.clear(text)
    await user.type(text, 'PRICE please')
    await user.click(screen.getByRole('button', { name: en.accountDetail.practice.send }))
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        'https://api.test/v1/w/maya/practice/comments',
        expect.objectContaining({ method: 'POST', body: JSON.stringify({ accountId: 'a1', postId: 'mock_post_1', username: 'happy.customer', text: 'PRICE please' }) }),
      ),
    )
    expect(await screen.findByText(en.accountDetail.practice.sent)).toBeVisible()
  })

  it('hides the practice tools for real accounts', async () => {
    fetchMock.mockImplementation(async () => json({ ...detail, practice: false, account: { ...detail.account, provider: 'instagram' } }))
    await renderWithRouter(<AccountDetail slug="maya" accountId="a1" canManage />)
    expect(await screen.findByRole('heading', { name: en.accountDetail.posts.title })).toBeVisible()
    expect(screen.queryByRole('button', { name: en.accountDetail.practice.send })).toBeNull()
  })
})
