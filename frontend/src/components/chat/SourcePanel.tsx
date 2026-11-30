// Right-hand reference panel filled from the meta event (UI-02, policy §7 출처 카드 표시).

import { useEffect, useRef } from 'react'
import { Icon } from '@/components/common/Icon'
import type { VersionTone } from '@/hooks/useSources'
import type { SseSource } from '@/types/sse'

export interface PanelSource extends SseSource {
  versionLabel: string
  tone: VersionTone
}

function hostOf(url: string): string {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}

function fileOf(permalink: string): string {
  try {
    const { pathname } = new URL(permalink)
    return pathname.split('/').pop() ?? ''
  } catch {
    return ''
  }
}

function SourceCard({ source, active, reference = false }: { source: PanelSource; active: boolean; reference?: boolean }): JSX.Element {
  const ref = useRef<HTMLElement>(null)
  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [active])

  const segments = source.headingPath.split('>').map((s) => s.trim())
  const title = segments[segments.length - 1] ?? source.headingPath
  const parent = segments.slice(0, -1).join(' > ')

  return (
    <article ref={ref} className={`source-card${active ? ' active' : ''}${reference ? ' reference' : ''}`}>
      <div className="source-head">
        <span className="source-rank">[{String(source.rank)}]</span>
        <span className="source-title">{title}</span>
      </div>
      <div className="source-host">
        {hostOf(source.siteUrl)} <span className={`tag ${source.tone}`}>{source.versionLabel}</span>
      </div>
      <div className="source-sub">
        {parent !== '' ? `${parent} · ` : ''}
        {fileOf(source.permalink)} · 유사도 {source.similarity.toFixed(2)}
      </div>
      <div className="source-links">
        <a href={source.permalink} target="_blank" rel="noreferrer noopener">
          원문 보기(고정) <Icon name="external" size={11} />
        </a>
        <a href={source.siteUrl} target="_blank" rel="noreferrer noopener">
          문서 사이트(현재) <Icon name="external" size={11} />
        </a>
      </div>
    </article>
  )
}

interface SourcePanelProps {
  sources: PanelSource[]
  streaming: boolean
  activeRank: string | null
  /** ranks the finished answer cites; null keeps one list (streaming, or no citations) */
  cited?: ReadonlySet<string> | null
  /** set below 1100px: the panel opens over the page and closes with this */
  onClose?: () => void
}

export function SourcePanel({ sources, streaming, activeRank, cited = null, onClose }: SourcePanelProps): JSX.Element {
  const drawer = onClose !== undefined
  const citedCards = cited === null ? [] : sources.filter((s) => cited.has(String(s.rank)))
  // split only when the cited ranks match cards; otherwise keep the single list
  const split = citedCards.length > 0
  const others = split ? sources.filter((s) => !cited?.has(String(s.rank))) : []
  useEffect(() => {
    if (!drawer) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [drawer, onClose])

  return (
    <aside
      className={drawer ? 'source-panel drawer' : 'source-panel'}
      aria-label="참고 문서"
      role={drawer ? 'dialog' : undefined}
      aria-modal={drawer ? true : undefined}
    >
      <header className="source-panel-head">
        <Icon name="file" size={15} />
        <span>참고 문서</span>
        <span className="source-count">{sources.length}</span>
        {drawer && (
          <button type="button" className="icon-btn" onClick={onClose} title="닫기" aria-label="참고 문서 닫기">
            <Icon name="close" size={16} />
          </button>
        )}
      </header>
      <div className="source-panel-body">
        {streaming && (
          <div className="source-status">
            <span className="spinner" /> 출처를 먼저 보여 드리고, 답변을 만드는 중입니다
          </div>
        )}
        {split ? (
          <>
            <div className="source-group-label">답변에 인용된 문서 {citedCards.length}</div>
            {citedCards.map((s) => (
              <SourceCard key={String(s.rank)} source={s} active={activeRank === String(s.rank)} />
            ))}
            {others.length > 0 && (
              <>
                <div className="source-group-label">함께 검색된 문서 {others.length}</div>
                <p className="source-group-note">답변 본문이 인용하지 않은 문서입니다.</p>
                {others.map((s) => (
                  <SourceCard key={String(s.rank)} source={s} active={activeRank === String(s.rank)} reference />
                ))}
              </>
            )}
          </>
        ) : (
          sources.map((s) => <SourceCard key={String(s.rank)} source={s} active={activeRank === String(s.rank)} />)
        )}
      </div>
    </aside>
  )
}
