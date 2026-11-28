// @vitest-environment node
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const SRC = fileURLToPath(new URL('.', import.meta.url))
const PHYSICAL =
  /(^|[\s"'`:])(-?(ml|mr|pl|pr|left|right)-|text-(left|right)\b|border-[lr]\b|border-[lr]-|rounded-[lr]\b|rounded-[lr]-|float-(left|right))/

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return files(path)
    return /\.(tsx?|css)$/.test(name) && !/\.test\.tsx?$/.test(name) && !name.endsWith('.gen.ts') ? [path] : []
  })
}

describe('RTL readiness', () => {
  it('uses only logical direction utilities', () => {
    const offenders = files(SRC).flatMap((file) =>
      readFileSync(file, 'utf8')
        .split('\n')
        .map((line, i) => ({ line, i }))
        .filter(({ line }) => PHYSICAL.test(line))
        .map(({ line, i }) => `${relative(SRC, file)}:${i + 1}: ${line.trim()}`),
    )
    expect(offenders).toEqual([])
  })
})
