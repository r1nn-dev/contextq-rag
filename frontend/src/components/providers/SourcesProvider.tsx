import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { fetchSources } from '@/api/sources'
import { ApiError } from '@/api/http'
import { useAuth } from '@/hooks/useAuth'
import { SourcesContext, type SourcesState } from '@/hooks/useSources'
import type { ComparePair, GuestUsage, Source } from '@/types/sources'
import { retryRateLimited } from '@/utils/retryRateLimited'

export function SourcesProvider({ children }: { children: ReactNode }): JSX.Element {
  const [status, setStatus] = useState<SourcesState['status']>('loading')
  const [sources, setSources] = useState<Source[]>([])
  const [comparePairs, setComparePairs] = useState<ComparePair[]>([])
  const [guest, setGuest] = useState<GuestUsage | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const { status: authStatus } = useAuth()
  const loadedOnce = useRef(false)

  // `guest` depends on who is asking (api-spec 2.1), so load again whenever the session
  // changes (login, logout, expiry); wait for the start-up check so the first load is right
  useEffect(() => {
    if (authStatus === 'checking') return
    let cancelled = false
    // keep the current list on screen while reloading after a session change
    if (!loadedOnce.current) setStatus('loading')
    // a burst of reloads can hit the nginx limit for a moment; wait it out before showing an error
    retryRateLimited(fetchSources)
      .then((data) => {
        if (cancelled) return
        setSources(data.sources.filter((s) => s.enabled))
        setComparePairs(data.comparePairs)
        setGuest(data.guest ?? null)
        setErrorMessage(null)
        setStatus('ready')
        loadedOnce.current = true
      })
      .catch((err: unknown) => {
        // a failed reload keeps the list already shown; only the first load shows the error
        if (cancelled || loadedOnce.current) return
        setErrorMessage(err instanceof ApiError ? err.message : '버전 목록을 불러오지 못했습니다.')
        setStatus('error')
      })
    return () => {
      cancelled = true
    }
  }, [attempt, authStatus])

  const reload = useCallback(() => setAttempt((n) => n + 1), [])

  const value = useMemo<SourcesState>(
    () => ({ status, sources, comparePairs, guest, errorMessage, reload }),
    [status, sources, comparePairs, guest, errorMessage, reload],
  )
  return <SourcesContext.Provider value={value}>{children}</SourcesContext.Provider>
}
