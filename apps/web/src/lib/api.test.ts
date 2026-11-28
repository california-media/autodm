import { healthResponseSchema } from '@autodm/shared'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { API_BASE_URL, ApiError, apiFetch } from './api.ts'

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

const fetchMock = vi.fn<typeof fetch>()
beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

describe('apiFetch', () => {
  it('always sends cookies and parses the response with the schema', async () => {
    fetchMock.mockResolvedValueOnce(json(200, { status: 'ok', version: '1', time: '2026-11-28T00:00:00.000Z' }))
    const health = await apiFetch('/v1/health', healthResponseSchema)
    expect(health.version).toBe('1')
    expect(API_BASE_URL).toBe('https://api.test')
    expect(fetchMock).toHaveBeenCalledWith('https://api.test/v1/health', expect.objectContaining({ credentials: 'include' }))
  })

  it('adds a JSON content type when sending a body', async () => {
    fetchMock.mockResolvedValueOnce(json(201, { id: 'x' }))
    await apiFetch('/v1/x', z.object({ id: z.string() }), { method: 'POST', body: '{}' })
    const init = fetchMock.mock.calls[0]?.[1]
    expect(new Headers(init?.headers).get('content-type')).toBe('application/json')
  })

  it('returns undefined for 204', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }))
    await expect(apiFetch('/v1/x', z.undefined(), { method: 'POST' })).resolves.toBeUndefined()
  })

  it('turns API error bodies into ApiError', async () => {
    fetchMock.mockResolvedValueOnce(json(403, { error: { code: 'forbidden', message: 'No', requestId: 'r1' } }))
    await expect(apiFetch('/x', z.unknown())).rejects.toMatchObject({ status: 403, code: 'forbidden', requestId: 'r1' })
  })

  it('reports network failures and unknown error bodies', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await expect(apiFetch('/x', z.unknown())).rejects.toMatchObject({ status: 0, code: 'network_error' })
    fetchMock.mockResolvedValueOnce(new Response('<html>bad gateway</html>', { status: 502 }))
    const err = await apiFetch('/x', z.unknown()).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect(err).toMatchObject({ status: 502, code: 'unknown_error' })
  })

  it('rejects responses that do not match the contract', async () => {
    fetchMock.mockResolvedValueOnce(json(200, { status: 'down' }))
    await expect(apiFetch('/v1/health', healthResponseSchema)).rejects.toMatchObject({ code: 'invalid_response' })
  })
})
