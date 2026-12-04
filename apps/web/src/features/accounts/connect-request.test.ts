import { describe, expect, it } from 'vitest'
import { connectRequestBody } from './connect-request.ts'

// Option C test link: adding ?via=instagram to the page makes Connect use Instagram Login.
describe('connect request', () => {
  it('asks for Instagram Login only when the page address says so, and only for Instagram', () => {
    expect(JSON.parse(connectRequestBody('instagram', '?via=instagram'))).toEqual({ provider: 'instagram', via: 'instagram' })
    expect(JSON.parse(connectRequestBody('instagram', '?via=unified'))).toEqual({ provider: 'instagram', via: 'unified' })
    expect(JSON.parse(connectRequestBody('instagram', ''))).toEqual({ provider: 'instagram' })
    expect(JSON.parse(connectRequestBody('instagram', '?via=tiktok'))).toEqual({ provider: 'instagram' })
    expect(JSON.parse(connectRequestBody('mock', '?via=instagram'))).toEqual({ provider: 'mock' })
  })
})
