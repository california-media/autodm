import { expect, test } from '@playwright/test'
import type { APIRequestContext, Page } from '@playwright/test'

const API = 'http://localhost:8788'

async function verificationLink(request: APIRequestContext, email: string): Promise<string> {
  for (let i = 0; i < 20; i++) {
    const res = await request.get(`${API}/v1/dev/mailbox?to=${encodeURIComponent(email)}`)
    const { messages } = (await res.json()) as { messages: { links: string[] }[] }
    const link = messages[0]?.links[0]
    if (link) return link
    await new Promise((r) => setTimeout(r, 250))
  }
  throw new Error(`no email for ${email}`)
}

async function signUpAndVerify(page: Page, request: APIRequestContext, name: string, email: string) {
  await page.goto('/sign-up')
  await page.getByLabel('Your name').fill(name)
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill('correct-horse-battery')
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByRole('heading', { name: 'Check your inbox' })).toBeVisible()
  await page.goto(await verificationLink(request, email))
  await expect(page).toHaveURL(/\/welcome/)
}

async function createWorkspace(page: Page, name: string): Promise<void> {
  await page.getByLabel('Workspace name').fill(name)
  await page.getByRole('button', { name: 'Create workspace' }).click()
  await expect(page.getByRole('heading', { name: 'Connect Instagram' })).toBeVisible()
}

test('a new customer signs up, connects Instagram and manages their workspace', async ({ page, request, browser }) => {
  const stamp = Date.now()
  const ana = `ana+${stamp}@example.test`

  await page.goto('/')
  await page.getByRole('link', { name: 'Create account' }).first().click()
  await expect(page).toHaveURL(/\/sign-up/)
  await signUpAndVerify(page, request, 'Ana', ana)
  await createWorkspace(page, 'Maya Bakes')

  // Connect the practice Instagram account through the consent screen.
  await page.getByRole('button', { name: 'Connect' }).click()
  await expect(page).toHaveURL(/\/oauth\/mock/)
  await page.getByRole('button', { name: 'Allow' }).click()
  await expect(page).toHaveURL(/\/accounts\?connect=connected/)
  await expect(page.getByText('Instagram connected.')).toBeVisible()
  await expect(page.getByText('@demo.creator')).toBeVisible()
  const slug = new URL(page.url()).pathname.split('/')[2] ?? ''

  // The practice account page: a test comment travels through the real pipeline and shows up.
  await page.getByRole('link', { name: 'Open' }).click()
  await expect(page.getByRole('heading', { name: '@demo.creator' })).toBeVisible()
  await expect(page.getByText('New cupcake flavours 🧁').first()).toBeVisible()
  await page.getByLabel('Comment', { exact: true }).fill('PRICE please')
  await page.getByRole('button', { name: 'Send test comment' }).click()
  await expect(page.locator('ol li', { hasText: 'PRICE please' })).toBeVisible()
  await page.getByRole('link', { name: 'Connected accounts' }).first().click()

  // Overview reflects the connection and the trial.
  await page.getByRole('link', { name: 'Overview' }).click()
  await expect(page.getByText('1 of 4 done')).toBeVisible()
  await expect(page.getByText('14 days left in your trial')).toBeVisible()
  await expect(page.getByRole('link', { name: /Inbox/ })).toHaveCount(0)
  await expect(page.locator('[aria-disabled="true"]', { hasText: 'Inbox' })).toContainText('Soon')

  // Settings → time zone, then the activity log tells the story.
  await page.getByRole('link', { name: 'Settings' }).click()
  // Onboarding picked the browser's zone (Asia/Dubai, fixed in the Playwright config); change it.
  await expect(page.getByLabel('Time zone')).toHaveValue('Asia/Dubai')
  await page.getByLabel('Time zone').selectOption('Europe/London')
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByText('Changes saved')).toBeVisible()
  await page.getByRole('tab', { name: 'Activity' }).click()
  await expect(page.getByText('Ana changed workspace settings')).toBeVisible()
  await expect(page.getByText('Ana connected @demo.creator')).toBeVisible()

  // Signing out protects deep links, and signing in returns there.
  await page.getByRole('button', { name: 'Your account' }).click()
  await page.getByRole('menuitem', { name: 'Sign out' }).click()
  await expect(page).toHaveURL(/\/sign-in/)
  await page.goto(`/w/${slug}/accounts`)
  await expect(page).toHaveURL(new RegExp(`/sign-in\\?next=.*${slug}.*accounts`))
  await page.getByLabel('Email').fill(ana)
  await page.getByLabel('Password').fill('correct-horse-battery')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page).toHaveURL(new RegExp(`/w/${slug}/accounts$`))

  // Another customer can't open Ana's workspace; they land in their own.
  const bobContext = await browser.newContext()
  const bob = await bobContext.newPage()
  await signUpAndVerify(bob, request, 'Bob', `bob+${stamp}@example.test`)
  await createWorkspace(bob, 'Bob Shop')
  await bob.getByRole('button', { name: 'Skip for now' }).click()
  await expect(bob).toHaveURL(/\/w\/bob-shop/)
  await bob.goto(`/w/${slug}`)
  await expect(bob).toHaveURL(/\/w\/bob-shop/)
  await expect(bob.getByText('Maya Bakes')).toHaveCount(0)
  await bobContext.close()
})
