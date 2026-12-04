import { describe, expect, it } from 'vitest'
import { CAPABILITIES } from '../capabilities.ts'
import { ROLES, canManageWorkspace } from '../roles.ts'
import { isValidTimeZone } from '../timezones.ts'
import { CONNECT_RESULTS, accountListSchema, connectStartSchema } from './accounts.ts'
import { auditPageSchema } from './audit.ts'
import { authConfigSchema } from './auth-config.ts'
import { providerCatalogSchema } from './providers.ts'
import { overviewSchema, updateWorkspaceSchema, workspaceSchema } from './workspace.ts'

const NOW = '2026-11-28T00:00:00.000Z'
const trial = { endsAt: NOW, daysLeft: 14, active: true }

describe('roles and time zones', () => {
  it('lets only owners and admins manage a workspace', () => {
    expect(ROLES).toEqual(['owner', 'admin', 'member'])
    expect(canManageWorkspace('owner')).toBe(true)
    expect(canManageWorkspace('admin')).toBe(true)
    expect(canManageWorkspace('member')).toBe(false)
  })

  it('accepts every IANA name browsers report, including modern renames (final review #1)', () => {
    for (const tz of ['Asia/Kolkata', 'Europe/Kyiv', 'Asia/Ho_Chi_Minh', 'Asia/Kathmandu', 'America/Argentina/Buenos_Aires']) {
      expect(isValidTimeZone(tz)).toBe(true)
    }
    expect(isValidTimeZone('')).toBe(false)
  })

  it('accepts real IANA time zones and UTC only', () => {
    expect(isValidTimeZone('Asia/Dubai')).toBe(true)
    expect(isValidTimeZone('UTC')).toBe(true)
    expect(isValidTimeZone('Mars/Base')).toBe(false)
  })

  it('lists the spec capability set', () => {
    expect(CAPABILITIES).toContain('private_reply')
    expect(CAPABILITIES).toContain('follow_status')
    expect(CAPABILITIES).toHaveLength(12)
  })
})

describe('workspace contracts', () => {
  it('requires at least one change and trims names', () => {
    expect(() => updateWorkspaceSchema.parse({})).toThrow()
    expect(updateWorkspaceSchema.parse({ name: '  Maya Bakes  ' }).name).toBe('Maya Bakes')
    expect(() => updateWorkspaceSchema.parse({ timezone: 'Mars/Base' })).toThrow()
    expect(() => updateWorkspaceSchema.parse({ name: '   ' })).toThrow()
    expect(() => updateWorkspaceSchema.parse({ name: 'x'.repeat(61) })).toThrow()
  })

  it('parses workspace and overview responses', () => {
    expect(
      workspaceSchema.parse({ id: '1', slug: 'maya', name: 'Maya', timezone: 'UTC', role: 'owner', trial }).role,
    ).toBe('owner')
    expect(() => workspaceSchema.parse({ id: '1', slug: 'maya', name: 'Maya', timezone: 'UTC', role: 'god', trial })).toThrow()
    const checklist = { accountConnected: true, automationCreated: false, automationTested: false, automationActive: false }
    expect(overviewSchema.parse({ checklist, trial, accounts: 1 }).accounts).toBe(1)
  })
})

describe('accounts, providers, audit, auth config', () => {
  it('validates provider ids on connect', () => {
    expect(connectStartSchema.parse({ provider: 'mock' }).provider).toBe('mock')
    expect(() => connectStartSchema.parse({ provider: 'myspace' })).toThrow()
  })

  it('parses account lists without secrets', () => {
    const account = {
      id: 'a',
      provider: 'mock',
      username: 'maya.bakes',
      displayName: 'Maya',
      avatarUrl: null,
      status: 'active',
      connectedAt: NOW,
      capabilities: ['private_reply'],
    }
    expect(accountListSchema.parse({ accounts: [account] }).accounts).toHaveLength(1)
    expect(() => accountListSchema.parse({ accounts: [{ ...account, capabilities: ['teleport'] }] })).toThrow()
  })

  it('says which login connected each account (null when unknown)', () => {
    const account = {
      id: 'a',
      provider: 'instagram',
      username: 'maya.bakes',
      displayName: 'Maya',
      avatarUrl: null,
      status: 'active',
      connectedAt: NOW,
      capabilities: ['private_reply'],
    }
    const logins = accountListSchema
      .parse({ accounts: [{ ...account, login: 'instagram' }, { ...account, login: 'unified' }, { ...account, login: null }] })
      .accounts.map((a) => a.login)
    expect(logins).toEqual(['instagram', 'unified', null])
    expect(() => accountListSchema.parse({ accounts: [{ ...account, login: 'myspace' }] })).toThrow()
  })

  it('has a connect result for Instagram accounts that are not Business or Creator accounts', () => {
    expect(CONNECT_RESULTS).toContain('not_professional')
  })

  it('parses catalogs, audit pages and auth config', () => {
    expect(
      providerCatalogSchema.parse({ providers: [{ id: 'instagram', name: 'Instagram', available: false, reason: 'Soon' }] })
        .providers[0]?.available,
    ).toBe(false)
    expect(
      auditPageSchema.parse({
        items: [{ id: 'x', action: 'account.connected', actor: { id: 'u', name: 'Ana' }, target: null, meta: {}, createdAt: NOW }],
        nextBefore: null,
      }).items,
    ).toHaveLength(1)
    expect(authConfigSchema.parse({ google: false, mockProvider: true, devMailbox: true }).mockProvider).toBe(true)
  })
})
