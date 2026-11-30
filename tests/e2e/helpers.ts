import { expect } from '@playwright/test'
import type { APIRequestContext, Page } from '@playwright/test'

export const API = 'http://localhost:8788'

export async function verificationLink(request: APIRequestContext, email: string): Promise<string> {
  for (let i = 0; i < 20; i++) {
    const res = await request.get(`${API}/v1/dev/mailbox?to=${encodeURIComponent(email)}`)
    const { messages } = (await res.json()) as { messages: { links: string[] }[] }
    const link = messages[0]?.links[0]
    if (link) return link
    await new Promise((r) => setTimeout(r, 250))
  }
  throw new Error(`no email for ${email}`)
}

export async function signUpAndVerify(page: Page, request: APIRequestContext, name: string, email: string) {
  await page.goto('/sign-up')
  await page.getByLabel('Your name').fill(name)
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill('correct-horse-battery')
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByRole('heading', { name: 'Check your inbox' })).toBeVisible()
  await page.goto(await verificationLink(request, email))
  await expect(page).toHaveURL(/\/welcome/)
}

export async function createWorkspace(page: Page, name: string): Promise<void> {
  await page.getByLabel('Workspace name').fill(name)
  await page.getByRole('button', { name: 'Create workspace' }).click()
  await expect(page.getByRole('heading', { name: 'Connect Instagram' })).toBeVisible()
}

/** New customer with a workspace and the practice Instagram account connected. */
export async function practiceWorkspace(page: Page, request: APIRequestContext, name: string): Promise<void> {
  await signUpAndVerify(page, request, name, `${name.toLowerCase()}+${Date.now()}@example.test`)
  await createWorkspace(page, `${name} Shop`)
  await page.getByRole('button', { name: 'Connect' }).click()
  // Practice usernames are unique per server: each test connects its own.
  await page.getByLabel('Practice username').fill(`${name.toLowerCase()}.${Date.now().toString(36)}`)
  await page.getByRole('button', { name: 'Allow' }).click()
  await expect(page.getByText('Instagram connected.')).toBeVisible()
}
