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
  health: { receiving: 'yes', signup: 'ok', problem: null, lastCommentAt: '2026-11-28T11:00:00.000Z', accessExpiresAt: null, messagesBlocked: false, missedMessages: 0 },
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

  it('lets you tap a button AutoDM sent, as the person who got it', async () => {
    const user = userEvent.setup()
    const withButton = {
      ...detail,
      outbox: [
        {
          id: 'o1',
          kind: 'private_reply',
          to: 'c1',
          recipient: 'happy.customer',
          text: 'Tap below to get the link',
          quickReplies: null,
          buttons: [
            { type: 'url', title: 'Visit profile', url: 'https://www.instagram.com/maya.bakes/' },
            { type: 'postback', title: 'Send it', payload: 'autodm:0123456789abcdef01234567:wait_tap' },
          ],
          createdAt: '2026-11-28T11:00:00.000Z',
        },
      ],
    }
    fetchMock.mockImplementation(async (_url, init) => (init?.method === 'POST' ? json({ accepted: 1 }, 202) : json(withButton)))
    await renderWithRouter(<AccountDetail slug="maya" accountId="a1" canManage />)
    await user.click(await screen.findByRole('button', { name: 'Follow, then tap “Send it”' }))
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        'https://api.test/v1/w/maya/practice/messages',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ accountId: 'a1', username: 'happy.customer', text: 'Send it', payload: 'autodm:0123456789abcdef01234567:wait_tap', follow: true }),
        }),
      ),
    )
    await user.click(screen.getByRole('button', { name: 'Tap “Send it”' }))
    await waitFor(() => expect(fetchMock.mock.calls.filter(([u]) => String(u).endsWith('/practice/messages'))).toHaveLength(2))
    // The card shows both buttons; "Visit profile" opens the account's Instagram profile.
    expect(screen.getByRole('link', { name: 'Visit profile' })).toHaveAttribute('href', 'https://www.instagram.com/maya.bakes/')
  })

  it('tells a real account what to check when no comments have arrived (go-live)', async () => {
    fetchMock.mockImplementation(async () =>
      json({
        ...detail,
        practice: false,
        account: { ...detail.account, provider: 'instagram' },
        comments: [],
        health: { receiving: 'not_yet', signup: 'ok', problem: null, lastCommentAt: null, accessExpiresAt: null, messagesBlocked: false, missedMessages: 0 },
      }),
    )
    await renderWithRouter(<AccountDetail slug="maya" accountId="a1" canManage />)
    expect(await screen.findByText(en.accountDetail.health.notYet.title)).toBeVisible()
    expect(screen.getByText(en.accountDetail.health.notYet.checks.live)).toBeVisible()
    expect(screen.getByText(en.accountDetail.health.notYet.checks.tester)).toBeVisible()
  })

  it('offers to retry when Instagram refused to send comments (go-live)', async () => {
    const user = userEvent.setup()
    fetchMock.mockImplementation(async (_url, init) =>
      init?.method === 'POST'
        ? json({ signup: 'ok', problem: null })
        : json({ ...detail, health: { receiving: 'problem', signup: 'failed', problem: 'not_approved', lastCommentAt: null, accessExpiresAt: null, messagesBlocked: false, missedMessages: 0 } }),
    )
    await renderWithRouter(<AccountDetail slug="maya" accountId="a1" canManage />)
    expect(await screen.findByText(en.accountDetail.health.problems.not_approved)).toBeVisible()
    await user.click(screen.getByRole('button', { name: en.accountDetail.health.retry }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('https://api.test/v1/w/maya/accounts/a1/resubscribe', expect.objectContaining({ method: 'POST' })))
  })

  it('offers Try again when AutoDM never managed to ask Instagram for comments (go-live final review M4)', async () => {
    fetchMock.mockImplementation(async () =>
      json({
        ...detail,
        practice: false,
        account: { ...detail.account, provider: 'instagram' },
        health: { receiving: 'not_yet', signup: 'unknown', problem: null, lastCommentAt: null, accessExpiresAt: null, messagesBlocked: false, missedMessages: 0 },
      }),
    )
    await renderWithRouter(<AccountDetail slug="maya" accountId="a1" canManage />)
    expect(await screen.findByRole('button', { name: en.accountDetail.health.retry })).toBeVisible()
  })

  describe('messages blocked by Instagram (live test 2026-11-30)', () => {
    const blocked = {
      ...detail,
      practice: false,
      account: { ...detail.account, provider: 'instagram' },
      health: { ...detail.health, messagesBlocked: true, missedMessages: 2 },
    }

    it('says how to fix it, who is waiting, and sends the missed messages after Check again', async () => {
      const user = userEvent.setup()
      fetchMock.mockImplementation(async (_url, init) => (init?.method === 'POST' ? json({ messages: 'ok', resent: 2 }) : json(blocked)))
      await renderWithRouter(<AccountDetail slug="maya" accountId="a1" canManage />)
      expect(await screen.findByText(en.accountDetail.messages.title)).toBeVisible()
      expect(screen.getByText(en.accountDetail.messages.fix)).toBeVisible()
      expect(screen.getByText('2 people are waiting for their messages. AutoDM sends them as soon as messages work again.')).toBeVisible()
      await user.click(screen.getByRole('button', { name: en.accountDetail.messages.check }))
      await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('https://api.test/v1/w/maya/accounts/a1/messages/check', expect.objectContaining({ method: 'POST' })))
      expect(await screen.findByText('Messages work again. Sent 2 missed messages.')).toBeVisible()
    })

    it('says so when Instagram still refuses', async () => {
      const user = userEvent.setup()
      fetchMock.mockImplementation(async (_url, init) => (init?.method === 'POST' ? json({ messages: 'blocked', resent: 0 }) : json(blocked)))
      await renderWithRouter(<AccountDetail slug="maya" accountId="a1" canManage />)
      await user.click(await screen.findByRole('button', { name: en.accountDetail.messages.check }))
      expect(await screen.findByText(en.accountDetail.messages.stillBlocked)).toBeVisible()
    })

    it('shows nothing about messages when they work', async () => {
      await renderWithRouter(<AccountDetail slug="maya" accountId="a1" canManage />)
      await screen.findByText(en.accountDetail.health.yes)
      expect(screen.queryByText(en.accountDetail.messages.title)).toBeNull()
    })
  })

  it('shows the platform name instead of a fixed label', async () => {
    await renderWithRouter(<AccountDetail slug="maya" accountId="a1" canManage />)
    expect(await screen.findByText(en.accountDetail.platform.mock)).toBeVisible()
  })

  it('hides the practice tools for real accounts', async () => {
    fetchMock.mockImplementation(async () => json({ ...detail, practice: false, account: { ...detail.account, provider: 'instagram' } }))
    await renderWithRouter(<AccountDetail slug="maya" accountId="a1" canManage />)
    expect(await screen.findByRole('heading', { name: en.accountDetail.posts.title })).toBeVisible()
    expect(screen.queryByRole('button', { name: en.accountDetail.practice.send })).toBeNull()
  })
})
