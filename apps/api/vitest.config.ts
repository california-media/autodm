import { defineProject } from 'vitest/config'

export default defineProject({
  test: {
    name: 'api',
    include: ['src/**/*.test.ts'],
    globalSetup: ['../../packages/core/src/testing/mongo-global-setup.ts'],
    testTimeout: 20_000,
    hookTimeout: 120_000,
  },
})
