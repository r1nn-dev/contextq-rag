import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { login as apiLogin, logout as apiLogout, onSessionLost, restoreSession } from '@/api/auth'
import { AuthContext, type AuthState } from '@/hooks/useAuth'
import type { Credentials, Me } from '@/types/auth'

const LOST_MESSAGE: Record<string, string> = {
  AUTH_REFRESH_REUSED: '보안을 위해 로그아웃되었습니다. 다시 로그인해주세요.',
  AUTH_REFRESH_EXPIRED: '로그인 유효 기간(7일)이 지났습니다. 다시 로그인해주세요.',
}

const RESTORE_FAILED = '로그인 상태를 확인하지 못했습니다. 잠시 후 새로고침해주세요.'

export function AuthProvider({ children }: { children: ReactNode }): JSX.Element {
  const [status, setStatus] = useState<AuthState['status']>('checking')
  const [user, setUser] = useState<Me | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [warning, setWarning] = useState<string | null>(null)

  // restore the session from the refresh cookie (the token itself is not persisted)
  useEffect(() => {
    let cancelled = false
    void restoreSession().then((result) => {
      if (cancelled) return
      setUser(result.kind === 'user' ? result.me : null)
      setStatus(result.kind === 'user' ? 'user' : 'guest')
      // the cookie may still be valid; a reload after the limit resets restores the session
      setWarning(result.kind === 'unavailable' ? RESTORE_FAILED : null)
    })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(
    () =>
      onSessionLost((code) => {
        setUser(null)
        setStatus('guest')
        setNotice(LOST_MESSAGE[code] ?? '로그인이 만료되었습니다. 다시 로그인해주세요.')
      }),
    [],
  )

  const login = useCallback(async (credentials: Credentials) => {
    const me = await apiLogin(credentials)
    setUser(me)
    setStatus('user')
    setNotice(null)
    setWarning(null)
  }, [])

  const logout = useCallback(async () => {
    try {
      await apiLogout()
    } finally {
      setUser(null)
      setStatus('guest')
    }
  }, [])

  const clearNotice = useCallback(() => setNotice(null), [])

  const value = useMemo<AuthState>(
    () => ({ status, user, notice, warning, login, logout, clearNotice }),
    [status, user, notice, warning, login, logout, clearNotice],
  )
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
