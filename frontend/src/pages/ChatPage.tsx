// Chat screen: new conversation, live stream, compare mode and reopened conversations
// (docs/ui/screenshots/03, 06~10, 12, 13, 15).

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Navigate, useLocation, useNavigate, useParams } from 'react-router'
import { fetchConversation } from '@/api/conversations'
import { ApiError } from '@/api/http'
import { AssistantMessage } from '@/components/chat/AssistantMessage'
import type { CompareSideInfo } from '@/components/chat/CompareResultView'
import { Composer, SnapshotHintText } from '@/components/chat/Composer'
import { DeleteConversationDialog } from '@/components/chat/DeleteConversationDialog'
import { GuestLimitModal } from '@/components/chat/GuestLimitModal'
import { SourcePanel, type PanelSource } from '@/components/chat/SourcePanel'
import { Icon } from '@/components/common/Icon'
import { turnsFromDetail } from '@/hooks/savedTurns'
import { useAuth } from '@/hooks/useAuth'
import { guestHistory } from '@/hooks/guestHistory'
import { useConversationList } from '@/hooks/useConversationList'
import { newChatWarning, requestNewChat, setNewChatGuard } from '@/hooks/newChatGuard'
import { NARROW_QUERY, useMediaQuery } from '@/hooks/useMediaQuery'
import { useGuestUsage } from '@/hooks/useGuestUsage'
import { findSource, frameworkName, useSources, versionTone } from '@/hooks/useSources'
import { useSseQuery, type Turn } from '@/hooks/useSseQuery'
import { isRecord } from '@/types/api'
import type { ChatMode } from '@/types/chat'
import type { ConversationDetail } from '@/types/conversation'
import type { Source } from '@/types/sources'
import { finishedCitedRanks } from '@/utils/citations'
import { formatDate } from '@/utils/format'
import { differingSnapshots, snapshotHint, type SnapshotInfo } from '@/utils/snapshot'
import { EXAMPLE_QUESTIONS, pickQuestions } from '@/utils/suggestions'
import '@/styles/chat.css'
import '@/styles/compare.css'

const READ_ONLY_CODES = new Set(['CONVERSATION_FULL', 'SOURCE_UNAVAILABLE'])

function freshToken(state: unknown): number {
  return isRecord(state) && typeof state.fresh === 'number' ? state.fresh : 0
}

/** Follow new text only while the reader is this close to the bottom (px). */
const FOLLOW_THRESHOLD = 80

const FIXED_VERSION_MESSAGE = '대화 중에는 버전을 바꿀 수 없습니다. 다른 버전은 새 대화에서 고르세요.'

function labelOf(sources: Source[], key: string | null | undefined): string {
  return findSource(sources, key)?.versionLabel ?? key ?? ''
}

function snapshotsOf(turn: Turn, sources: Source[]): SnapshotInfo[] {
  const meta = turn.meta
  if (meta === null) return []
  if (meta.commitShaA !== undefined && meta.commitShaB !== undefined) {
    return [
      { label: labelOf(sources, meta.sourceKeyA), commitSha: meta.commitShaA, ingestedAt: meta.ingestedAtA ?? '' },
      { label: labelOf(sources, meta.sourceKeyB), commitSha: meta.commitShaB, ingestedAt: meta.ingestedAtB ?? '' },
    ]
  }
  if (meta.commitSha === undefined || meta.ingestedAt === undefined) return []
  return [{ label: labelOf(sources, meta.sourceKey), commitSha: meta.commitSha, ingestedAt: meta.ingestedAt }]
}

/** Active index of each version the next question will use; a disabled version has none. */
function activeSnapshotsOf(sources: Source[], keys: (string | null)[]): SnapshotInfo[] {
  return keys.flatMap((key) => {
    const s = findSource(sources, key)
    return s === null ? [] : [{ label: s.versionLabel, commitSha: s.activeRun.commitSha, ingestedAt: s.activeRun.ingestedAt }]
  })
}

function compareSides(sources: Source[], turn: Turn): { a: CompareSideInfo; b: CompareSideInfo } {
  const ranks = (turn.meta?.sources ?? []).map((s) => String(s.rank))
  const side = (key: string | null, prefix: string): CompareSideInfo => ({
    label: labelOf(sources, key),
    tone: versionTone(sources, key),
    sourceCount: ranks.filter((r) => r.startsWith(prefix)).length,
  })
  return { a: side(turn.request.sourceKeyA, 'A'), b: side(turn.request.sourceKeyB, 'B') }
}

export function ChatPage(): JSX.Element {
  const location = useLocation()
  const navigate = useNavigate()
  const params = useParams()
  const routeId = params.conversationId !== undefined ? Number(params.conversationId) : null

  const { status, sources, comparePairs, errorMessage, reload } = useSources()
  const guest = useGuestUsage()
  const { user } = useAuth()
  const conversationList = useConversationList()
  const isGuest = user === null
  // below 1100px the source panel is a drawer opened from a citation or the header button
  const narrow = useMediaQuery(NARROW_QUERY)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [versionNote, setVersionNote] = useState(false)
  const closeDrawer = useCallback(() => setDrawerOpen(false), [])

  const [limitCode, setLimitCode] = useState<string | null>(null)
  const [pickedKey, setPickedKey] = useState<string | null>(null)
  const [pickedMode, setPickedMode] = useState<ChatMode>('SINGLE')
  const [draft, setDraft] = useState('')
  // picked once per page so the chips do not change under the pointer (design.md §4.2 예시 질문)
  const [examples] = useState(() => pickQuestions(EXAMPLE_QUESTIONS, 3))
  const [focusKey, setFocusKey] = useState<string | null>(null)
  const [activeRank, setActiveRank] = useState<string | null>(null)
  const [loaded, setLoaded] = useState<ConversationDetail | null>(null)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [readOnly, setReadOnly] = useState(false)
  const [continuing, setContinuing] = useState(false)
  const listRef = useRef<HTMLDivElement>(null)
  // true while the reader is at the bottom; scrolling up to read stops the auto-follow
  const followRef = useRef(true)

  const { turns, conversationId, busy, ask, stop, reset } = useSseQuery({
    onMeta: () => {
      if (isGuest) guest.recordQuestion()
    },
    onPreStreamError: (err) => {
      if (err.code === 'GUEST_QUOTA_EXCEEDED') guest.markExhausted()
      if (err.code === 'GUEST_QUOTA_EXCEEDED' || err.code === 'GUEST_SESSION_LIMIT') setLimitCode(err.code)
      if (READ_ONLY_CODES.has(err.code)) setReadOnly(true)
    },
    onFinish: () => {
      if (!isGuest) conversationList.refresh()
    },
  })

  const conversationRef = useRef(conversationId)
  conversationRef.current = conversationId
  const routeRef = useRef(routeId)
  routeRef.current = routeId
  const stateRef = useRef<unknown>(location.state)
  stateRef.current = location.state
  // react-router v6 hands out a new navigate on every location change; effects below must
  // not re-run for that, or the URL sync would bounce back to the streamed conversation
  const navigateRef = useRef(navigate)
  navigateRef.current = navigate

  // "새 대화" buttons outside this page ask here whether something would be lost (design.md §4.2)
  const guardRef = useRef({ isGuest, questionCount: turns.length, busy })
  guardRef.current = { isGuest, questionCount: turns.length, busy }
  useEffect(() => {
    setNewChatGuard(() => newChatWarning(guardRef.current))
    return () => setNewChatGuard(null)
  }, [])

  // the fixed-version note closes by itself; it only says where to pick another version
  useEffect(() => {
    if (!versionNote) return
    const timer = setTimeout(() => setVersionNote(false), 4000)
    return () => clearTimeout(timer)
  }, [versionNote])

  // "새 대화" navigates with a fresh token; start over when it changes
  const fresh = freshToken(location.state)
  useEffect(() => {
    reset()
    setDraft('')
    setDrawerOpen(false)
    setFocusKey(null)
    setActiveRank(null)
    setLoaded(null)
    setReadOnly(false)
    setContinuing(false)
    setPickedMode('SINGLE')
  }, [fresh, reset])

  // open a saved conversation unless it is the one being streamed in this view
  useEffect(() => {
    if (routeId === null || isGuest) return
    if (Number.isNaN(routeId)) {
      navigateRef.current('/history', { replace: true })
      return
    }
    if (routeId === conversationRef.current) return
    let cancelled = false
    setLoading(true)
    setLoadError(null)
    fetchConversation(routeId)
      .then((detail) => {
        if (cancelled) return
        reset({ conversationId: detail.conversationId, turns: turnsFromDetail(detail) })
        setLoaded(detail)
        setReadOnly(detail.status === 'READ_ONLY')
        setContinuing(false)
        setFocusKey(null)
        setActiveRank(null)
      })
      .catch((err: unknown) => {
        if (cancelled) return
        // missing and someone else's conversation look the same (INV-14) → back to the list
        if (err instanceof ApiError && err.code === 'CONVERSATION_NOT_FOUND') {
          navigateRef.current('/history', { replace: true, state: { notice: '대화를 찾을 수 없습니다.' } })
          return
        }
        setLoadError(err instanceof ApiError ? err.message : '대화를 불러오지 못했습니다.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
      setLoading(false)
    }
  }, [routeId, isGuest, reset])

  // the first meta of a new conversation carries its id; move the URL there without remounting
  useEffect(() => {
    if (conversationId !== null && conversationId !== routeRef.current) {
      navigateRef.current(`/chat/${conversationId}`, { replace: true, state: stateRef.current })
    }
  }, [conversationId])

  useEffect(() => {
    const el = listRef.current
    if (el !== null && followRef.current) el.scrollTop = el.scrollHeight
  }, [turns])

  const onScroll = useCallback(() => {
    const el = listRef.current
    if (el !== null) followRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < FOLLOW_THRESHOLD
  }, [])

  // mode and version are fixed once the conversation starts (INV-10)
  const comparePair = comparePairs.find((p) => p.compareEnabled) ?? null
  const compareAllowed = !isGuest && comparePair !== null
  const first = turns[0]?.request
  const mode: ChatMode = loaded?.mode ?? first?.mode ?? (compareAllowed ? pickedMode : 'SINGLE')
  const isCompare = mode === 'COMPARE'
  const sourceKey = loaded?.sourceKey ?? first?.sourceKey ?? pickedKey ?? sources[0]?.sourceKey ?? null
  // the pair order is always old = A, new = B (policy §3.2)
  const keyA = loaded?.sourceKeyA ?? first?.sourceKeyA ?? comparePair?.sourceKeyA ?? null
  const keyB = loaded?.sourceKeyB ?? first?.sourceKeyB ?? comparePair?.sourceKeyB ?? null
  const source = findSource(sources, sourceKey)
  const tone = versionTone(sources, sourceKey)
  const labelA = labelOf(sources, keyA)
  const labelB = labelOf(sources, keyB)
  const framework = frameworkName(sources) ?? '공식 문서'
  // one line for the whole conversation instead of one per answer (policy §7 스냅샷 표시)
  const activeSnapshots = activeSnapshotsOf(sources, isCompare ? [keyA, keyB] : [sourceKey])
  const hint = snapshotHint(activeSnapshots)
  // the tab-local count is approximate; the input stays enabled so the server's
  // GUEST_QUOTA_EXCEEDED response decides and opens the login modal
  const exhausted = isGuest && guest.used >= guest.limit

  const panelTurn = useMemo(() => {
    const focused = turns.find((t) => t.key === focusKey)
    if (focused?.meta?.sources !== undefined && focused.meta.sources.length > 0) return focused
    // otherwise follow the latest turn; a NO_CONTEXT answer has no panel (screenshot 10)
    const latest = turns[turns.length - 1]
    return latest !== undefined && (latest.meta?.sources?.length ?? 0) > 0 ? latest : null
  }, [turns, focusKey])

  const panelSources = useMemo<PanelSource[]>(() => {
    const meta = panelTurn?.meta
    return (meta?.sources ?? []).map((s) => {
      // compare ranks carry their side: A1 → version A, B2 → version B (policy §5.6)
      const rank = String(s.rank)
      const key = rank.startsWith('A') ? meta?.sourceKeyA : rank.startsWith('B') ? meta?.sourceKeyB : meta?.sourceKey
      return { ...s, versionLabel: labelOf(sources, key), tone: versionTone(sources, key) }
    })
  }, [panelTurn, sources])

  const submit = useCallback(
    (question: string) => {
      setDraft('')
      setFocusKey(null)
      setActiveRank(null)
      // a new question always brings the view back to the bottom
      followRef.current = true
      if (isCompare) {
        if (keyA === null || keyB === null) return
        void ask(question, { mode: 'COMPARE', sourceKey: null, sourceKeyA: keyA, sourceKeyB: keyB })
        return
      }
      if (sourceKey === null) return
      // guests send the on-screen turns for the query rewrite; members use the server DB (policy §5.1)
      const history = isGuest ? guestHistory(turns) : undefined
      void ask(question, { mode: 'SINGLE', sourceKey, sourceKeyA: null, sourceKeyB: null }, history)
    },
    [ask, isCompare, isGuest, keyA, keyB, sourceKey, turns],
  )

  const startNew = (): void => requestNewChat(() => navigate('/chat', { state: { fresh: Date.now() } }))

  // saved conversations belong to signed-in users only (api-spec 0.6)
  if (isGuest && routeId !== null) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />
  }

  if (status === 'loading' || loading) {
    return (
      <div className="center-fill">
        <span className="spinner" />
        <p className="muted">{loading ? '대화를 불러오는 중입니다…' : '버전 목록을 불러오는 중입니다…'}</p>
      </div>
    )
  }
  if (loadError !== null) {
    return (
      <div className="center-fill">
        <Icon name="alert" size={28} className="state-icon" />
        <h2>대화를 불러오지 못했습니다</h2>
        <p className="muted">{loadError}</p>
        <button type="button" className="btn btn-outline btn-sm" onClick={() => navigate('/history')}>
          이력으로 돌아가기
        </button>
      </div>
    )
  }
  if (status === 'error' || sources.length === 0) {
    return (
      <div className="center-fill">
        <Icon name="alert" size={28} className="state-icon" />
        {/* a failed request and an empty catalog are different situations */}
        <h2>{status === 'error' ? '버전 목록을 불러오지 못했습니다' : '질문할 수 있는 버전이 없습니다'}</h2>
        <p className="muted">{errorMessage ?? '활성화된 문서 인덱스가 없습니다. 잠시 후 다시 시도해주세요.'}</p>
        <button type="button" className="btn btn-outline btn-sm" onClick={reload}>
          다시 불러오기
        </button>
      </div>
    )
  }

  const last = turns[turns.length - 1]
  const lastNoContext = last?.done?.status === 'NO_CONTEXT'
  // the banner states the limit; the input only says what to do (design.md §4.2 게스트 안내)
  const placeholder = exhausted
    ? '로그인한 뒤 질문하세요'
    : isCompare && turns.length === 0
      ? `${labelA}·${labelB} 문서에 함께 물을 질문을 입력하세요`
      : turns.length === 0
        ? `${framework} 공식 문서에 대해 질문하세요`
        : lastNoContext
          ? '질문을 바꿔 다시 입력하세요'
          : '이어서 질문하세요'
  const showPanel = panelSources.length > 0
  const panelCited = panelTurn !== null ? finishedCitedRanks(panelTurn.text, panelTurn.done) : null
  const versionLabel = isCompare ? `${labelA} · ${labelB}` : (source?.versionLabel ?? '')
  // before the first question the header holds the pickers; afterwards they are fixed (INV-10)
  const beforeFirst = loaded === null && turns.length === 0

  // on narrow screens the drawer has no other opener than citations, so saved conversations need
  // the button too (design.md §4.2)
  const drawerButton = showPanel && narrow && (
    <button type="button" className="header-status-btn" onClick={() => setDrawerOpen(true)}>
      <Icon name="file" size={13} /> 참고 문서 {panelSources.length}개
    </button>
  )
  const status_ = busy ? (
    <span className="header-status">
      <span className="spinner" /> 답변 생성 중…
    </span>
  ) : loaded !== null ? (
    <>
      <span className="faint header-status">
        {readOnly ? '읽기 전용 · ' : ''}
        {formatDate(loaded.updatedAt)}
      </span>
      {drawerButton}
    </>
  ) : (
    showPanel &&
    (narrow ? (
      drawerButton
    ) : (
      <span className="faint header-status">
        <Icon name="clip" size={13} /> {isCompare ? '각 버전 참고 문서 포함' : `참고 ${panelSources.length}개`}
      </span>
    ))
  )

  // left: version (design.md §4.2)
  const versionControl =
    beforeFirst && !isCompare ? (
      <div className="segmented" role="group" aria-label="질문할 버전">
        {sources.map((s) => (
          <button
            key={s.sourceKey}
            type="button"
            aria-pressed={s.sourceKey === sourceKey}
            title={`${s.displayName} · ${s.activeRun.commitSha.slice(0, 7)} · ${s.activeRun.ingestedAt} 수집`}
            onClick={() => setPickedKey(s.sourceKey)}
          >
            {s.versionLabel}
          </button>
        ))}
      </div>
    ) : (
      // fixed after the first question (INV-10); say where to pick another version (design.md §4.2)
      <span className="fixed-version">
        <button
          type="button"
          className={`tag tag-button ${isCompare ? 'tone-c' : tone}`}
          title={FIXED_VERSION_MESSAGE}
          aria-describedby={versionNote ? 'fixed-version-note' : undefined}
          onClick={() => setVersionNote((v) => !v)}
        >
          {isCompare ? `${labelA} ↔ ${labelB}` : versionLabel}
        </button>
        {versionNote && (
          <span id="fixed-version-note" className="fixed-version-note" role="status">
            {FIXED_VERSION_MESSAGE}
          </span>
        )}
      </span>
    )

  // right: mode; guests see compare locked and get the login notice (api-spec 0.6)
  const modeControl = beforeFirst ? (
    <div className="segmented" role="group" aria-label="답변 모드">
      <button type="button" aria-pressed={!isCompare} onClick={() => setPickedMode('SINGLE')}>
        단일
      </button>
      <button
        type="button"
        aria-pressed={isCompare}
        className={compareAllowed ? undefined : 'locked'}
        disabled={!isGuest && comparePair === null}
        title={
          compareAllowed
            ? `${labelA}·${labelB} 답을 나란히 봅니다`
            : isGuest
              ? '로그인한 뒤 쓸 수 있습니다'
              : '지금은 비교할 수 있는 버전 쌍이 없습니다'
        }
        onClick={() => {
          if (compareAllowed) setPickedMode('COMPARE')
          else if (isGuest) setLimitCode('GUEST_MODE_NOT_ALLOWED')
        }}
      >
        {!compareAllowed && <Icon name="lock" size={12} />}
        비교
      </button>
    </div>
  ) : (
    <span className="tag tag-plain">{isCompare ? '비교 모드' : '단일 모드'}</span>
  )

  // saved conversations of a member can be deleted; not while an answer is streaming (design.md §4.2)
  const deleteButton = loaded !== null && !isGuest && (
    <button
      type="button"
      className="icon-btn"
      title="대화 삭제"
      aria-label="대화 삭제"
      disabled={busy}
      onClick={() => setDeleting(true)}
    >
      <Icon name="trash" size={15} />
    </button>
  )
  const header = (
    <header className="page-header">
      {loaded !== null && <h1 className="conv-heading">{loaded.title}</h1>}
      {versionControl}
      <span className="spacer" />
      {modeControl}
      {status_}
      {deleteButton}
    </header>
  )

  const composer = (placement: 'center' | 'bottom'): JSX.Element => (
    <Composer
      placeholder={placeholder}
      disabled={busy}
      value={draft}
      onChange={setDraft}
      onSubmit={submit}
      onStop={stop}
      streaming={busy}
      autoFocus={placement === 'center' || continuing}
      placement={placement}
      snapshot={hint}
    />
  )

  let footer: JSX.Element | null
  if (beforeFirst) {
    footer = null
  } else if (readOnly) {
    footer = (
      <div className="chat-actions">
        <span className="muted">읽기 전용 대화입니다. 메시지가 100개에 도달했거나 더 이상 질문할 수 없는 버전입니다.</span>
        <button type="button" className="btn btn-primary" onClick={startNew}>
          새 대화
        </button>
      </div>
    )
  } else if (loaded !== null && !continuing && !busy) {
    footer = (
      <div className="chat-actions">
        <button type="button" className="btn btn-primary" onClick={() => setContinuing(true)}>
          이어서 질문하기
        </button>
        <button type="button" className="btn btn-outline" onClick={startNew}>
          새 대화
        </button>
        {hint !== null && (
          <span className="faint chat-actions-hint">
            <SnapshotHintText hint={hint} />
          </span>
        )}
      </div>
    )
  } else {
    footer = composer('bottom')
  }

  return (
    <div className="chat-layout">
      <section className="chat-main">
        {/* the count lives in the sidebar footer; the banner only warns near the limit (design.md §4.2) */}
        {isGuest && guest.limit - guest.used <= 1 && (
          <div className="banner banner-warn">
            <Icon name="info" size={15} />
            {guest.used >= guest.limit
              ? `게스트 질문 ${guest.limit}회를 모두 사용했습니다. 로그인하면 계속 질문할 수 있습니다.`
              : '게스트 질문이 1회 남았습니다. 로그인하면 하루 100회까지 질문할 수 있습니다.'}
          </div>
        )}
        {header}

        <div className="chat-scroll" ref={listRef} onScroll={onScroll}>
          {beforeFirst ? (
            <div className="chat-empty">
              <div className="chat-empty-inner">
                {isCompare ? (
                  <>
                    <h2>두 버전의 답을 나란히 봅니다</h2>
                    <p>
                      같은 질문을 {labelA}·{labelB} 문서에 함께 묻고, 달라진 점을 표로 정리합니다.
                    </p>
                  </>
                ) : (
                  <>
                    <h2>{source?.displayName ?? framework} 공식 문서에 질문하세요</h2>
                    <p>이 버전 문서에서 찾은 내용으로만 답합니다</p>
                  </>
                )}
                {composer('center')}
                {isCompare && (
                  <div className="suggestions">
                    {examples.map((q) => (
                      <button key={q} type="button" className="chip" onClick={() => setDraft(q)}>
                        {q}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="turns">
              {turns.map((turn) => (
                <div key={turn.key} className="turn">
                  <div className="user-bubble">{turn.question}</div>
                  <AssistantMessage
                    turn={turn}
                    snapshots={differingSnapshots(snapshotsOf(turn, sources), activeSnapshots)}
                    versionLabel={
                      turn.request.mode === 'COMPARE'
                        ? `${labelOf(sources, turn.request.sourceKeyA)} · ${labelOf(sources, turn.request.sourceKeyB)}`
                        : labelOf(sources, turn.request.sourceKey)
                    }
                    compare={turn.request.mode === 'COMPARE' ? compareSides(sources, turn) : undefined}
                    canRetry={!readOnly}
                    sourceLabel={(key) => labelOf(sources, key)}
                    onRetry={() => submit(turn.question)}
                    onCitation={(rank) => {
                      setFocusKey(turn.key)
                      setActiveRank(rank)
                      setDrawerOpen(true)
                    }}
                    onSuggest={(q) => {
                      setContinuing(true)
                      setDraft(q)
                    }}
                    onFocus={() => setFocusKey(turn.key)}
                  />
                </div>
              ))}
            </div>
          )}
        </div>

        {footer}
      </section>

      {limitCode !== null && <GuestLimitModal code={limitCode} onClose={() => setLimitCode(null)} />}
      {deleting && loaded !== null && (
        <DeleteConversationDialog
          conversationId={loaded.conversationId}
          onClose={() => setDeleting(false)}
          onDeleted={() => {
            setDeleting(false)
            conversationList.refresh()
            navigate('/chat', { state: { fresh: Date.now() } })
          }}
        />
      )}

      {showPanel && narrow && drawerOpen && <div className="drawer-backdrop" onClick={closeDrawer} aria-hidden="true" />}
      {showPanel && (!narrow || drawerOpen) && (
        <SourcePanel
          sources={panelSources}
          streaming={panelTurn?.phase === 'streaming'}
          activeRank={panelTurn?.key === focusKey ? activeRank : null}
          cited={panelCited}
          onClose={narrow ? closeDrawer : undefined}
        />
      )}
    </div>
  )
}
