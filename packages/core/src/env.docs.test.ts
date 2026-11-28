import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { envSchema } from './env.ts'

const DOC = fileURLToPath(new URL('../../../docs/env.md', import.meta.url))

describe('docs/env.md', () => {
  it('documents every environment variable the code validates', () => {
    expect(existsSync(DOC)).toBe(true)
    const doc = readFileSync(DOC, 'utf8')
    const missing = Object.keys(envSchema.shape).filter((key) => !doc.includes(`\`${key}\``))
    expect(missing).toEqual([])
  })
})
