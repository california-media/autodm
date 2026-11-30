import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'

const en = JSON.parse(readFileSync(new URL('../../apps/web/src/i18n/locales/en.json', import.meta.url), 'utf8')) as {
  landing: { title: string }
  notFound: { title: string }
}

test('landing renders without JavaScript', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false })
  const page = await context.newPage()
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(en.landing.title)
  await context.close()
})

test('dark preference applies before paint', async ({ browser }) => {
  const context = await browser.newContext({ colorScheme: 'dark' })
  const page = await context.newPage()
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('html')).toHaveClass(/(^|\s)dark(\s|$)/)
  await context.close()
})

test('deep SPA link falls back to the app shell', async ({ page }) => {
  await page.goto('/w/demo/no-such-page')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(en.notFound.title)
})

test('no console errors on landing', async ({ page }) => {
  const errors: string[] = []
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text())
  })
  page.on('pageerror', (err) => errors.push(err.message))
  await page.goto('/')
  await page.waitForLoadState('networkidle')
  expect(errors).toEqual([])
})

test('landing has no horizontal scroll at 360px', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 360, height: 740 } })
  const page = await context.newPage()
  await page.goto('/')
  await page.waitForTimeout(2600) // let the hero sequence finish
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow).toBeLessThanOrEqual(0)
  await context.close()
})
