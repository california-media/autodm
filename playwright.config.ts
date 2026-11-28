import { defineConfig, devices } from '@playwright/test'

const WEB_PORT = 4173
const API_PORT = 8788

export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: '**/*.spec.ts',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  timeout: 60_000,
  // Fixed time zone so onboarding's browser-detected default is the same on every machine.
  use: { baseURL: `http://localhost:${WEB_PORT}`, trace: 'retain-on-failure', timezoneId: 'Asia/Dubai' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      // In-memory database + API with the dev mailer and practice Instagram.
      command: 'node --import tsx tests/e2e/server.ts',
      url: `http://localhost:${API_PORT}/v1/health`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      command: 'npm run build -w @autodm/web && npm run preview -w @autodm/web',
      url: `http://localhost:${WEB_PORT}`,
      env: { VITE_API_URL: `http://localhost:${API_PORT}` },
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ],
})
