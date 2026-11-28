import { defineProject } from 'vitest/config'

export default defineProject({
  test: {
    name: 'core',
    include: ['src/**/*.test.ts'],
    globalSetup: ['./src/testing/mongo-global-setup.ts'],
    testTimeout: 20_000,
    hookTimeout: 120_000,
  },
})
