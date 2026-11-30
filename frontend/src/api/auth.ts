// docs/specs/api-spec.md > 1. 인증, policy §1.2

import type { Credentials, Me, SignupResponse, TokenResponse } from '@/types/auth'
import { ApiError, requestJson, setRefresher } from './http'
import { getAccessToken, setAccessToken } from './tokenStore'

type SessionLostListener = (code: string) => void
const sessionLostListeners = new Set<SessionLostListener>()

/** Called when a signed-in session ends without the user logging out (expiry, reuse detection). */
export function onSessionLost(listener: SessionLostListener): () => void {
  sessionLostListeners.add(listener)
  return () => {
    sessionLostListeners.delete(listener)
  }
}

export function signup(credentials: Credentials): Promise<SignupResponse> {
  return requestJson<SignupResponse>(
    '/auth/signup',
    { method: 'POST', body: JSON.stringify(credentials) },
    { auth: false },
  )
}

/** Logs in and loads the profile. A failed profile load drops the token so no half session remains. */
export async function login(credentials: Credentials): Promise<Me> {
  const token = await requestJson<TokenResponse>(
    '/auth/login',
    { method: 'POST', body: JSON.stringify(credentials) },
    { auth: false },
  )
  setAccessToken(token.accessToken)
  try {
    return await fetchMe()
  } catch (err) {
    setAccessToken(null)
    throw err
  }
}

/** Outcome of one refresh. `ended` is false for transient failures (429, 5xx, network). */
export type RefreshResult = { ok: true } | { ok: false; ended: boolean; retryAfterSec: number | null }

/** Only a 401 from the refresh endpoint ends the session (api-spec 1.3 에러 "로그인 화면"). */
function endsSession(err: unknown): boolean {
  return err instanceof ApiError && err.status === 401
}

async function runRefresh(conflictRetried: boolean): Promise<RefreshResult> {
  try {
    const token = await requestJson<TokenResponse>('/auth/refresh', { method: 'POST' }, { auth: false })
    setAccessToken(token.accessToken)
    return { ok: true }
  } catch (err) {
    const code = err instanceof ApiError ? err.code : 'NETWORK_ERROR'
    // another tab rotated first; the cookie already holds the new token (api-spec 1.3)
    if (code === 'AUTH_REFRESH_CONFLICT' && !conflictRetried) return runRefresh(true)
    if (!endsSession(err)) {
      // a rate limit or outage says nothing about the cookie; keep the session and let the
      // caller's request fail so the user can retry (QA-UI-05·06)
      return { ok: false, ended: false, retryAfterSec: err instanceof ApiError ? err.retryAfterSec : null }
    }
    const hadSession = getAccessToken() !== null
    setAccessToken(null)
    if (hadSession || code === 'AUTH_REFRESH_REUSED') {
      sessionLostListeners.forEach((listener) => listener(code))
    }
    return { ok: false, ended: true, retryAfterSec: null }
  }
}

let inflight: Promise<RefreshResult> | null = null

/** Single-flight refresh: concurrent callers in this tab share one request (policy §1.2). */
export function refreshAccessToken(): Promise<RefreshResult> {
  if (inflight === null) {
    inflight = runRefresh(false).finally(() => {
      inflight = null
    })
  }
  return inflight
}

setRefresher(() => refreshAccessToken().then((result) => result.ok))

export type RestoreResult = { kind: 'user'; me: Me } | { kind: 'guest' } | { kind: 'unavailable' }

/** Attempts and longest wait for restoring the session at start-up. */
export const RESTORE_ATTEMPTS = 3
const RESTORE_MAX_WAIT_SEC = 10

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Restores the session from the refresh cookie at start-up.
 * Transient failures are retried after Retry-After (1 s when absent, at most 10 s).
 * The token and the result always agree: no token is left behind for a guest result.
 */
export async function restoreSession(wait: (ms: number) => Promise<void> = sleep): Promise<RestoreResult> {
  for (let attempt = 1; ; attempt += 1) {
    let retryAfterSec: number | null = null
    if (getAccessToken() === null) {
      const refreshed = await refreshAccessToken()
      if (!refreshed.ok && refreshed.ended) return { kind: 'guest' }
      if (!refreshed.ok) retryAfterSec = refreshed.retryAfterSec
    }
    if (getAccessToken() !== null) {
      try {
        return { kind: 'user', me: await fetchMe() }
      } catch (err) {
        if (endsSession(err)) {
          setAccessToken(null)
          return { kind: 'guest' }
        }
        retryAfterSec = err instanceof ApiError ? err.retryAfterSec : null
      }
    }
    if (attempt >= RESTORE_ATTEMPTS) {
      setAccessToken(null)
      return { kind: 'unavailable' }
    }
    await wait(Math.min(retryAfterSec ?? 1, RESTORE_MAX_WAIT_SEC) * 1000)
  }
}

export async function logout(): Promise<void> {
  try {
    await requestJson<null>('/auth/logout', { method: 'POST' }, { auth: false })
  } finally {
    setAccessToken(null)
  }
}

export function fetchMe(): Promise<Me> {
  return requestJson<Me>('/auth/me')
}
