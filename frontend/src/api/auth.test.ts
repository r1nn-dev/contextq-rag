import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { login, onSessionLost, refreshAccessToken, restoreSession, RESTORE_ATTEMPTS } from './auth'
import { setTransport } from './http'
import { getAccessToken, setAccessToken } from './tokenStore'

type Reply = Response | Error

function ok(data: unknown): Response {
  return new Response(JSON.stringify({ success: true, data }), { status: 200 })
}

function fail(status: number, code: string, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify({ success: false, error: { code, message: code, details: [] } }), {
    status,
    headers,
  })
}

const TOKEN = { accessToken: 'new-token', tokenType: 'Bearer', expiresIn: 1800 }
const ME = { userId: 1, email: 'user@example.com', role: 'ROLE_USER' }

/** Replies per path in order; records every called path. */
function serve(replies: Record<string, Reply[]>): string[] {
  const calls: string[] = []
  setTransport((input) => {
    const path = input.replace(/^.*\/api\/v1/, '')
    calls.push(path)
    const next = replies[path]?.shift()
    if (next === undefined) throw new Error(`unexpected call ${path}`)
    return next instanceof Error ? Promise.reject(next) : Promise.resolve(next)
  })
  return calls
}

const noWait = vi.fn(() => Promise.resolve())

beforeEach(() => {
  setAccessToken(null)
  noWait.mockClear()
})

afterEach(() => {
  setAccessToken(null)
})

describe('refreshAccessToken', () => {
  it('keeps the session on a rate limit (QA-UI-05)', async () => {
    setAccessToken('old-token')
    const lost = vi.fn()
    const off = onSessionLost(lost)
    serve({ '/auth/refresh': [fail(429, 'RATE_LIMITED', { 'Retry-After': '6' })] })

    const result = await refreshAccessToken()

    expect(result).toEqual({ ok: false, ended: false, retryAfterSec: 6 })
    expect(getAccessToken()).toBe('old-token')
    expect(lost).not.toHaveBeenCalled()
    off()
  })

  it('keeps the session on a network error (QA-UI-06)', async () => {
    setAccessToken('old-token')
    serve({ '/auth/refresh': [new TypeError('Failed to fetch')] })

    const result = await refreshAccessToken()

    expect(result).toMatchObject({ ok: false, ended: false })
    expect(getAccessToken()).toBe('old-token')
  })

  it('ends the session on a 401 refresh error (api-spec 1.3)', async () => {
    setAccessToken('old-token')
    const lost = vi.fn()
    const off = onSessionLost(lost)
    serve({ '/auth/refresh': [fail(401, 'AUTH_REFRESH_EXPIRED')] })

    const result = await refreshAccessToken()

    expect(result).toEqual({ ok: false, ended: true, retryAfterSec: null })
    expect(getAccessToken()).toBeNull()
    expect(lost).toHaveBeenCalledWith('AUTH_REFRESH_EXPIRED')
    off()
  })
})

describe('restoreSession', () => {
  it('waits for Retry-After and tries again after a rate limit', async () => {
    serve({
      '/auth/refresh': [fail(429, 'RATE_LIMITED', { 'Retry-After': '6' }), ok(TOKEN)],
      '/auth/me': [ok(ME)],
    })

    const result = await restoreSession(noWait)

    expect(result).toEqual({ kind: 'user', me: ME })
    expect(noWait).toHaveBeenCalledWith(6000)
  })

  it('returns guest without waiting when there is no refresh cookie', async () => {
    serve({ '/auth/refresh': [fail(401, 'AUTH_REFRESH_MISSING')] })

    expect(await restoreSession(noWait)).toEqual({ kind: 'guest' })
    expect(noWait).not.toHaveBeenCalled()
  })

  it('drops the token when the profile cannot be loaded, so no half session remains', async () => {
    serve({
      '/auth/refresh': [ok(TOKEN)],
      '/auth/me': Array.from({ length: RESTORE_ATTEMPTS }, () => fail(502, 'HTTP_502')),
    })

    const result = await restoreSession(noWait)

    expect(result).toEqual({ kind: 'unavailable' })
    expect(getAccessToken()).toBeNull()
    expect(noWait).toHaveBeenCalledTimes(RESTORE_ATTEMPTS - 1)
  })

  it('reuses the refreshed token when only the profile call failed', async () => {
    const calls = serve({
      '/auth/refresh': [ok(TOKEN)],
      '/auth/me': [new TypeError('Failed to fetch'), ok(ME)],
    })

    expect(await restoreSession(noWait)).toEqual({ kind: 'user', me: ME })
    expect(calls).toEqual(['/auth/refresh', '/auth/me', '/auth/me'])
  })
})

describe('login', () => {
  it('drops the token when the profile load fails after login', async () => {
    serve({ '/auth/login': [ok(TOKEN)], '/auth/me': [fail(500, 'INTERNAL_ERROR')] })

    await expect(login({ email: 'user@example.com', password: 'pw' })).rejects.toMatchObject({
      code: 'INTERNAL_ERROR',
    })
    expect(getAccessToken()).toBeNull()
  })
})
