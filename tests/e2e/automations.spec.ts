import { expect, test } from '@playwright/test'
import { practiceWorkspace } from './helpers.ts'

test('an owner creates a PRICE automation, turns it on and watches it answer a practice comment', async ({ page, request }) => {
  await practiceWorkspace(page, request, 'Lina')

  await page.getByRole('link', { name: 'Automations' }).click()
  await expect(page.getByText('No automations yet')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Automations' })).toHaveAttribute('data-status', 'active')
  await expect(page.getByRole('link', { name: 'Connected accounts' })).not.toHaveAttribute('data-status', 'active')
  await page.getByRole('link', { name: 'Create your first automation' }).click()

  // The defaults already say: comments containing PRICE → public reply + private message.
  await expect(page.getByText('PRICE', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Add a link' }).click()
  await page.getByLabel('Link text').fill('Price list')
  await page.getByLabel('Link', { exact: true }).fill('https://example.com/prices')
  await page.getByRole('button', { name: 'Create and turn on' }).click()
  await expect(page).toHaveURL(/\/automations\/[0-9a-f]{24}$/)
  await expect(page.getByText('On', { exact: true }).first()).toBeVisible()

  // Try it on the practice account.
  await page.getByRole('link', { name: 'Open the practice account' }).click()
  await page.getByLabel('Comment', { exact: true }).fill('PRICE please')
  await page.getByRole('button', { name: 'Send test comment' }).click()
  const outbox = page.locator('section', { has: page.getByRole('heading', { name: 'Messages AutoDM sent (practice)' }) })
  await expect(outbox.getByText(/^Public reply/)).toBeVisible()
  await expect(outbox.getByText(/^Private reply/)).toBeVisible()
  await expect(outbox.getByText(/Price list: https:\/\/example\.com\/prices/)).toBeVisible()

  // The run log tells the story.
  await page.getByRole('link', { name: 'Automations' }).click()
  await expect(page.getByText('1 run')).toBeVisible()
  await page.getByRole('link', { name: 'Price list' }).click()
  await expect(page.getByText('@happy.customer commented “PRICE please”')).toBeVisible()
  await expect(page.getByText('Completed')).toBeVisible()
  await expect(page.getByText('Replied publicly: Sent you a DM 💌')).toBeVisible()

  // Overview checklist is complete.
  await page.getByRole('link', { name: 'Overview' }).click()
  await expect(page.getByText('4 of 4 done')).toBeVisible()
})

test('the follower check asks non-followers to follow, then sends once they do', async ({ page, request }) => {
  await practiceWorkspace(page, request, 'Omar')

  await page.getByRole('link', { name: 'Automations' }).click()
  await page.getByRole('link', { name: 'New automation' }).click()
  await page.getByRole('switch', { name: 'Only send the message to people who follow you' }).click()
  await page.getByRole('button', { name: 'Create and turn on' }).click()
  await expect(page).toHaveURL(/\/automations\/[0-9a-f]{24}$/)

  await page.getByRole('link', { name: 'Open the practice account' }).click()
  await page.getByLabel('Comment as').fill('sam_nonfollower')
  await page.getByRole('button', { name: 'Send test comment' }).click()
  const outbox = page.locator('section', { has: page.getByRole('heading', { name: 'Messages AutoDM sent (practice)' }) })
  await expect(outbox.getByText('Tap the button and I’ll send it over 👇').or(outbox.getByText("Tap the button and I'll send it over 👇"))).toBeVisible()

  // Tap without following → asked to follow first.
  // The card has both buttons; "Visit profile" opens the account's Instagram profile.
  await expect(outbox.getByRole('link', { name: 'Visit profile' }).first()).toBeVisible()
  await outbox.getByRole('button', { name: 'Tap “I’m following ✅”' }).or(outbox.getByRole('button', { name: "Tap “I'm following ✅”" })).first().click()
  await expect(outbox.getByText('Follow us first, then tap the button again 💛')).toBeVisible()

  // Follow, then tap → the content arrives.
  await outbox
    .getByRole('button', { name: 'Follow, then tap “I’m following ✅”' })
    .or(outbox.getByRole('button', { name: "Follow, then tap “I'm following ✅”" }))
    .first()
    .click()
  await expect(outbox.getByText(/Here's our price list/)).toBeVisible()
})
