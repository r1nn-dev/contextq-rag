// Assistant side of one turn: loading → streaming → done / NO_CONTEXT / error.

import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Icon } from '@/components/common/Icon'
import type { Turn } from '@/hooks/useSseQuery'
import { errorGuide } from '@/utils/errorGuide'
import type { SnapshotInfo } from '@/utils/snapshot'
import { EXAMPLE_QUESTIONS, pickQuestions } from '@/utils/suggestions'
import { symbolWarningView } from '@/utils/symbolWarnings'
import { CompareResultView, type CompareSideInfo } from './CompareResultView'
import { Markdown, type CitationContext } from './Markdown'

const NO_CONTEXT_REASON: Record<string, string> = {
  LOW_SIMILARITY: '공식 문서에서 질문과 충분히 가까운 내용을 찾지 못해 답변을 만들지 않았습니다.',
  LLM_ABSTAIN: '공식 문서에서 찾은 내용만으로는 답할 수 없어 답변을 만들지 않았습니다.',
}

interface AssistantMessageProps {
  turn: Turn
  /** only snapshots that differ from the composer hint line (policy §7 스냅샷 표시) */
  snapshots: SnapshotInfo[]
  versionLabel: string
  /** set for compare-mode turns */
  compare?: { a: CompareSideInfo; b: CompareSideInfo }
  /** false for read-only conversations */
  canRetry?: boolean
  /** source key → version label, for the symbol warning badge */
  sourceLabel?: (sourceKey: string) => string
  onRetry: () => void
  onCitation: (rank: string) => void
  onSuggest: (question: string) => void
  onFocus: () => void
}

export function SnapshotLine({ snapshot }: { snapshot: SnapshotInfo }): JSX.Element {
  // policy §7 스냅샷 표시: under an answer only when it differs from the hint line,
  // "v1.x · e4f5a6b · 2026-10-05 수집"
  return (
    <span className="snapshot">
      {snapshot.label} · {snapshot.commitSha.slice(0, 7)} · {snapshot.ingestedAt} 수집
    </span>
  )
}

export function NoContextCard({
  reason,
  versionLabel,
  onSuggest,
}: {
  reason: string | null | undefined
  versionLabel: string
  onSuggest: (q: string) => void
}): JSX.Element {
  // picked once per card so the chips do not change under the pointer (design.md §4.2 예시 질문)
  const [examples] = useState(() => pickQuestions(EXAMPLE_QUESTIONS, 3))
  return (
    <div className="no-context">
      <div className="no-context-title">
        <Icon name="info" size={18} /> 관련 문서를 찾지 못했습니다
      </div>
      <p>
        {versionLabel} {NO_CONTEXT_REASON[reason ?? ''] ?? '공식 문서에서 근거를 찾지 못해 답변을 만들지 않았습니다.'}
      </p>
      <div className="faint">다른 질문을 시도해보세요</div>
      <div className="suggestions">
        {examples.map((q) => (
          <button key={q} type="button" className="chip" onClick={() => onSuggest(q)}>
            {q}
          </button>
        ))}
      </div>
    </div>
  )
}

/** Seconds left until a Retry-After wait ends; counts down once per second. */
function useSecondsLeft(total: number | null): number {
  const [left, setLeft] = useState(total ?? 0)
  useEffect(() => {
    if (total === null || total <= 0) return
    const started = Date.now()
    const timer = window.setInterval(() => {
      const next = Math.max(0, total - Math.floor((Date.now() - started) / 1000))
      setLeft(next)
      if (next === 0) window.clearInterval(timer)
    }, 1000)
    return () => window.clearInterval(timer)
  }, [total])
  return left
}

function ErrorBox({ turn, onRetry, canRetry }: { turn: Turn; onRetry: () => void; canRetry: boolean }): JSX.Element | null {
  const error = turn.error
  const guide = error !== null ? errorGuide(error.code, error.message) : null
  const left = useSecondsLeft(guide?.retry === 'wait' ? (error?.retryAfterSec ?? null) : null)
  if (error === null || guide === null) return null

  let action: ReactNode = null
  if (guide.retry === 'login') {
    action = (
      <Link to="/login" className="btn btn-primary btn-sm">
        로그인하고 계속하기
      </Link>
    )
  } else if (canRetry && guide.retry !== 'none') {
    action = (
      <button type="button" className="btn btn-outline btn-sm" onClick={onRetry} disabled={left > 0}>
        <Icon name="refresh" size={13} /> {left > 0 ? `${left}초 후 다시 질문` : '다시 질문하기'}
      </button>
    )
  }
  return (
    <div className="answer-error" role="alert">
      <div>
        <strong>{error.partial ? '답변이 중간에 멈췄습니다' : '답변을 받지 못했습니다'}</strong>
        <p>{guide.message}</p>
      </div>
      {action}
    </div>
  )
}

export function AssistantMessage({
  turn,
  snapshots,
  versionLabel,
  compare,
  canRetry = true,
  sourceLabel = (key) => key,
  onRetry,
  onCitation,
  onSuggest,
  onFocus,
}: AssistantMessageProps): JSX.Element {
  const cite = useMemo<CitationContext>(
    () => ({
      valid: new Set((turn.meta?.sources ?? []).map((s) => String(s.rank))),
      invalid: new Set((turn.done?.invalidCitations ?? []).map(String)),
      onSelect: onCitation,
    }),
    [turn.meta, turn.done, onCitation],
  )

  const noContext = turn.meta?.noContext === true || turn.done?.status === 'NO_CONTEXT'
  if (noContext) {
    return <NoContextCard reason={turn.done?.statusReason} versionLabel={versionLabel} onSuggest={onSuggest} />
  }

  const streaming = turn.phase === 'streaming'
  // compare mode has no token events; the whole result arrives in done (api-spec 부록 B.2)
  const waiting = turn.phase === 'waiting' || (streaming && turn.text === '')
  if (waiting && turn.error === null) {
    return (
      <div className="answer answer-loading">
        <span className="spinner" />
        {turn.meta === null
          ? '참고 문서를 검색하고 있습니다…'
          : compare !== undefined
            ? '두 버전 문서를 비교해 결과를 만들고 있습니다…'
            : '참고 문서를 기반으로 답변을 생성하고 있습니다…'}
      </div>
    )
  }

  const compareResult = compare !== undefined ? (turn.done?.compareResult ?? null) : null
  const symbols = compare === undefined ? symbolWarningView(turn.done?.symbolWarnings, sourceLabel) : null
  const hasBody = turn.text !== '' || compareResult !== null
  return (
    <div className={compare !== undefined ? 'answer-group wide' : 'answer-group'}>
      {hasBody && (
        <div className="answer" onClick={onFocus}>
          {compareResult !== null && compare !== undefined ? (
            <CompareResultView result={compareResult} a={compare.a} b={compare.b} cite={cite} />
          ) : (
            <Markdown text={turn.text} cite={cite} />
          )}
          {streaming && <span className="stream-cursor" aria-hidden="true" />}
          {/* only when there is something to show, so no empty line is left under the answer */}
          {turn.phase === 'done' &&
            (turn.done?.status === 'PARTIAL' ||
              symbols !== null ||
              snapshots.length > 0 ||
              Boolean(turn.meta?.rewrittenQuery)) && (
            <div className="answer-foot">
              {turn.done?.status === 'PARTIAL' && <span className="tag tag-warn">중단됨</span>}
              {symbols !== null && (
                <details className="symbol-warning">
                  <summary className="tag tag-warn">
                    <Icon name="alert" size={12} /> {symbols.summary}
                  </summary>
                  <ul>
                    {symbols.items.map((item) => (
                      <li key={item.symbol}>
                        <code>{item.symbol}</code> — {item.note}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              {snapshots.map((snapshot) => (
                <SnapshotLine key={snapshot.label} snapshot={snapshot} />
              ))}
              {turn.meta?.rewrittenQuery && (
                <details className="rewritten">
                  <summary>검색에 사용된 질의</summary>
                  <span>{turn.meta.rewrittenQuery}</span>
                </details>
              )}
            </div>
          )}
        </div>
      )}
      {turn.done?.status === 'PARTIAL' && canRetry && (
        <button type="button" className="btn btn-ghost btn-sm" onClick={onRetry}>
          <Icon name="refresh" size={13} /> 다시 생성
        </button>
      )}
      {turn.done?.status === 'FAILED' && turn.error === null && (
        <ErrorBox
          turn={{ ...turn, error: { code: turn.done.statusReason ?? 'FAILED', message: '답변 생성에 실패했습니다.', partial: hasBody, retryAfterSec: null } }}
          onRetry={onRetry}
          canRetry={canRetry}
        />
      )}
      <ErrorBox turn={turn} onRetry={onRetry} canRetry={canRetry} />
    </div>
  )
}
