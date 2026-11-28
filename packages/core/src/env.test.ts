import { describe, expect, it } from 'vitest'
import { EnvError, loadEnv } from './env.ts'

const base = {
  APP_ORIGIN: 'http://localhost:5173',
  API_ORIGIN: 'http://localhost:8787',
  MONGODB_URI: 'mongodb://127.0.0.1:27017',
}

describe('loadEnv', () => {
  it('applies local defaults', () => {
    const env = loadEnv(base)
    expect(env.QUEUE_DRIVER).toBe('inline')
    expect(env.ENABLE_SPIKE_ROUTES).toBe(false)
    expect(env.STAGE).toBe('local')
    expect(env.MONGODB_DB).toBe('autodm')
    expect(env.LOG_LEVEL).toBe('info')
  })

  it('parses ENABLE_SPIKE_ROUTES "true" as a boolean', () => {
    expect(loadEnv({ ...base, ENABLE_SPIKE_ROUTES: 'true' }).ENABLE_SPIKE_ROUTES).toBe(true)
  })

  it('requires SQS_QUEUE_URL when the sqs driver is selected', () => {
    expect(() => loadEnv({ ...base, QUEUE_DRIVER: 'sqs' })).toThrow(/SQS_QUEUE_URL/)
    expect(loadEnv({ ...base, QUEUE_DRIVER: 'sqs', SQS_QUEUE_URL: 'https://sqs.test/q' }).QUEUE_DRIVER).toBe('sqs')
  })

  it('requires ORIGIN_VERIFY_SECRET outside local', () => {
    expect(() => loadEnv({ ...base, STAGE: 'dev' })).toThrow(/ORIGIN_VERIFY_SECRET/)
    expect(() => loadEnv({ ...base, STAGE: 'dev', ORIGIN_VERIFY_SECRET: 'short' })).toThrow(/ORIGIN_VERIFY_SECRET/)
    expect(loadEnv({ ...base, STAGE: 'dev', ORIGIN_VERIFY_SECRET: 'x'.repeat(32) }).STAGE).toBe('dev')
  })

  it('requires COOKIE_DOMAIN to start with a dot', () => {
    expect(() => loadEnv({ ...base, COOKIE_DOMAIN: 'example.com' })).toThrow(/COOKIE_DOMAIN/)
    expect(loadEnv({ ...base, COOKIE_DOMAIN: '.example.com' }).COOKIE_DOMAIN).toBe('.example.com')
  })

  it('EnvError lists names but never values', () => {
    const bad = { ...base, MONGODB_URI: 'postgres://user:hunter2@x' }
    expect(() => loadEnv(bad)).toThrow(EnvError)
    try {
      loadEnv(bad)
    } catch (e) {
      expect(String(e)).toContain('MONGODB_URI')
      expect(String(e)).not.toContain('hunter2')
    }
  })

  it('reports every invalid key at once', () => {
    expect(() => loadEnv({})).toThrow(/APP_ORIGIN.*API_ORIGIN.*MONGODB_URI|MONGODB_URI.*APP_ORIGIN/s)
  })
})
