import { describe, expect, it } from 'vitest'
import { siteBuildEnv } from './site.ts'

describe('website bundle for Hostinger (go-live final review I5)', () => {
  it('needs the API address and a real contact email', () => {
    expect(siteBuildEnv({ api: 'https://api.maya.test', contact: 'hello@maya.test' })).toEqual({ VITE_API_URL: 'https://api.maya.test', VITE_CONTACT_EMAIL: 'hello@maya.test' })
    expect(() => siteBuildEnv({ api: 'https://api.maya.test' })).toThrow(/--contact/)
    expect(() => siteBuildEnv({ api: 'http://api.maya.test', contact: 'hello@maya.test' })).toThrow(/https/)
    expect(() => siteBuildEnv({ api: 'https://api.maya.test', contact: 'not-an-email' })).toThrow(/--contact/)
  })
})
