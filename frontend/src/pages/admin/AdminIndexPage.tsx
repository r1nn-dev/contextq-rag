// Index status dashboard (docs/ui/screenshots/16, api-spec 5.1 · 5.2).

import { useCallback, useEffect, useState } from 'react'
import { fetchIndexStatus, triggerIngest } from '@/api/admin'
import { ApiError } from '@/api/http'
import { ForbiddenView } from '@/components/admin/AdminLayout'
import { IngestConfirmDialog } from '@/components/admin/IngestConfirmDialog'
import { useSources, versionTone } from '@/hooks/useSources'
import type { AdminSourceStatus, IndexStatusResponse, IngestRunStatus } from '@/types/admin'
import { formatDateTime, formatNumber } from '@/utils/format'
import { anyInProgress, ingestErrorMessage, isInProgress, STAGE_LABEL } from '@/utils/ingest'

/** while a run is collecting the dashboard reloads itself (design.md §4.6 진행 표시) */
const POLL_MS = 5000

const RUN_BADGE: Partial<Record<IngestRunStatus, { label: string; className: string }>> = {
  ACTIVE: { label: '정상', className: 'tag tag-ok' },
  READY: { label: '활성화 대기', className: 'tag tag-warn' },
  FAILED: { label: '실패', className: 'tag tag-danger' },
  SUPERSEDED: { label: '교체됨', className: 'tag tag-muted' },
  PURGED: { label: '삭제됨', className: 'tag tag-muted' },
}

function runBadge(status: IngestRunStatus): JSX.Element {
  if (isInProgress(status)) {
    return <span className="tag tag-plain">{STAGE_LABEL[status] ?? status}</span>
  }
  const badge = RUN_BADGE[status] ?? { label: status, className: 'tag tag-plain' }
  return <span className={badge.className}>{badge.label}</span>
}

interface IngestControl {
  /** another run is in progress somewhere: ai-server runs one ingest at a time */
  blocked: boolean
  onStart: (source: AdminSourceStatus) => void
}

function versionOf(source: AdminSourceStatus, catalog: ReturnType<typeof useSources>['sources']): string {
  return catalog.find((s) => s.sourceKey === source.sourceKey)?.versionLabel ?? source.displayName
}

function SourceCard({ source, ingest }: { source: AdminSourceStatus; ingest: IngestControl | null }): JSX.Element {
  const { sources } = useSources()
  const run = source.activeRun
  const tone = versionTone(sources, source.sourceKey)
  const delta = run !== null && run.prevChunkCount !== null ? run.chunkCount - run.prevChunkCount : null

  return (
    <article className="admin-card">
      <div className="admin-card-head">
        <span className={`tag ${tone}`}>{versionOf(source, sources)}</span>
        {run !== null ? runBadge(run.status) : <span className="tag tag-danger">ACTIVE 없음</span>}
        {!source.enabled && <span className="tag tag-muted">비활성</span>}
        <span className="spacer" />
        <span className="faint">{source.displayName}</span>
        {ingest !== null && (
          <button
            type="button"
            className="btn btn-outline btn-sm"
            disabled={ingest.blocked}
            title={ingest.blocked ? '진행 중인 수집이 끝난 뒤 시작할 수 있습니다.' : undefined}
            onClick={() => ingest.onStart(source)}
          >
            재수집
          </button>
        )}
      </div>
      {run === null ? (
        <p className="muted">서비스 중인 인덱스가 없습니다(INDEX_NOT_ACTIVE).</p>
      ) : (
        <>
          <dl className="stat-grid">
            <div>
              <dt>청크 수</dt>
              <dd className="stat-big">
                {formatNumber(run.chunkCount)}
                {delta !== null && (
                  <span className={delta >= 0 ? 'delta up' : 'delta down'}>
                    {delta >= 0 ? '+' : ''}
                    {formatNumber(delta)}
                  </span>
                )}
              </dd>
            </div>
            <div>
              <dt>청크 전략</dt>
              <dd className="stat-big">{run.chunkStrategy}</dd>
            </div>
            <div>
              <dt>인덱스 SHA</dt>
              <dd className={`mono sha ${tone}`}>{run.commitSha.slice(0, 12)}</dd>
            </div>
            <div>
              <dt>수집 완료</dt>
              <dd>{formatDateTime(run.completedAt)}</dd>
            </div>
            <div>
              <dt>임베딩</dt>
              <dd>
                {run.embeddingModel} · {formatNumber(run.embeddingTokens)} 토큰 · ${run.embeddingCostUsd.toFixed(3)}
              </dd>
            </div>
            <div>
              <dt>소요 시간</dt>
              <dd>{(run.ingestDurationMs / 1000).toFixed(1)}초</dd>
            </div>
          </dl>
        </>
      )}
      <div className="run-list">
        <div className="run-list-title">최근 수집 이력</div>
        {source.recentRuns.map((r) => (
          <div key={r.ingestRunId} className="run-row">
            <span className="mono faint">#{r.ingestRunId}</span>
            {runBadge(r.status)}
            {r.failureStage !== undefined && <span className="faint">실패 단계: {r.failureStage}</span>}
            {r.status === 'READY' && (
              <span className="faint activate-hint">
                <code>make activate-index RUN={r.ingestRunId}</code>로 활성화합니다.
              </span>
            )}
            <span className="spacer" />
            <span className="faint">{r.startedAt !== null ? formatDateTime(r.startedAt) : '—'}</span>
          </div>
        ))}
      </div>
    </article>
  )
}

function UsageSummary({ usage }: { usage: IndexStatusResponse['usageSummary'] }): JSX.Element {
  const max = Math.max(1, ...usage.last7Days.map((d) => d.totalMessages))
  return (
    <section className="admin-card">
      <div className="admin-card-head">
        <h2>사용량</h2>
        <span className="spacer" />
        <span className="faint">오늘 {usage.today.date}</span>
      </div>
      <dl className="stat-grid four">
        <div>
          <dt>메시지</dt>
          <dd className="stat-big">{formatNumber(usage.today.totalMessages)}</dd>
        </div>
        <div>
          <dt>프롬프트 토큰</dt>
          <dd className="stat-big">{formatNumber(usage.today.promptTokens)}</dd>
        </div>
        <div>
          <dt>완료 토큰</dt>
          <dd className="stat-big">{formatNumber(usage.today.completionTokens)}</dd>
        </div>
        <div>
          <dt>게스트 세션</dt>
          <dd className="stat-big">{formatNumber(usage.today.guestSessions ?? 0)}</dd>
        </div>
      </dl>
      <table className="usage-table">
        <caption className="run-list-title">최근 7일</caption>
        <thead>
          <tr>
            <th scope="col">날짜</th>
            <th scope="col">메시지</th>
            <th scope="col" className="bar-col">
              <span className="sr-only">메시지 막대</span>
            </th>
            <th scope="col">프롬프트 토큰</th>
            <th scope="col">완료 토큰</th>
          </tr>
        </thead>
        <tbody>
          {usage.last7Days.map((d) => (
            <tr key={d.date}>
              <td>{d.date}</td>
              <td>{formatNumber(d.totalMessages)}</td>
              <td className="bar-col">
                <meter className="usage-bar" min={0} max={max} value={d.totalMessages} />
              </td>
              <td>{formatNumber(d.promptTokens)}</td>
              <td>{formatNumber(d.completionTokens)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

export function AdminIndexPage(): JSX.Element {
  const [data, setData] = useState<IndexStatusResponse | null>(null)
  const [checkedAt, setCheckedAt] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<ApiError | null>(null)
  const [ingestTarget, setIngestTarget] = useState<AdminSourceStatus | null>(null)
  const [starting, setStarting] = useState(false)
  const [ingestNotice, setIngestNotice] = useState<{ kind: 'info' | 'error'; text: string } | null>(null)
  const { sources: catalog } = useSources()

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setData(await fetchIndexStatus())
      setCheckedAt(new Date().toISOString())
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError('UNKNOWN', '인덱스 현황을 불러오지 못했습니다.', 0))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const running = data !== null && anyInProgress(data.sources)
  // reload only while something is collecting; a finished dashboard stays quiet (design.md §4.6)
  useEffect(() => {
    if (!running) return
    const timer = setInterval(() => void load(), POLL_MS)
    return () => clearInterval(timer)
  }, [running, load])

  const startIngest = (acceptDrift: boolean): void => {
    if (ingestTarget === null) return
    setStarting(true)
    setIngestNotice(null)
    triggerIngest(ingestTarget.sourceKey, acceptDrift)
      .then((started) => {
        setIngestNotice({ kind: 'info', text: `run #${started.ingestRunId} 수집을 시작했습니다. 진행 상태는 아래 최근 수집 이력에 보입니다.` })
        setIngestTarget(null)
        void load()
      })
      .catch((err: unknown) => {
        setIngestNotice({ kind: 'error', text: ingestErrorMessage(err) })
        setIngestTarget(null)
      })
      .finally(() => setStarting(false))
  }
  const ingest: IngestControl | null =
    data?.ingestEnabled === true ? { blocked: running, onStart: (source) => setIngestTarget(source) } : null

  if (error?.code === 'FORBIDDEN') return <ForbiddenView />

  return (
    <div className="admin-page">
      <header className="page-header">
        <h1>인덱스 현황</h1>
        <span className="spacer" />
        {checkedAt !== null && <span className="faint header-status">마지막 확인: {formatDateTime(checkedAt)}</span>}
        <button type="button" className="btn btn-outline btn-sm" onClick={() => void load()} disabled={loading}>
          새로 고침
        </button>
      </header>

      <div className="admin-body">
        {error !== null && (
          <div className="form-alert" role="alert">
            {error.message}
          </div>
        )}
        {ingestNotice !== null && (
          <div className={ingestNotice.kind === 'info' ? 'form-alert info' : 'form-alert'} role="alert">
            {ingestNotice.text}
          </div>
        )}
        {loading && data === null && (
          <div className="center-fill">
            <span className="spinner" />
          </div>
        )}

        {data !== null && (
          <>
            <div className="admin-grid">
              {data.sources.map((s) => (
                <SourceCard key={s.sourceKey} source={s} ingest={ingest} />
              ))}
            </div>

            {/* outside local·staging the trigger is blocked, so the screen keeps the server command note */}
            {!data.ingestEnabled && (
              <section className="admin-card">
                <h2>재인덱싱</h2>
                <p className="muted">
                  이 환경에서는 화면에서 재수집하지 않습니다. 로컬·스테이징 서버에서 <code>make ingest SOURCE=…</code>로 새
                  인덱스를 만들고, 검증이 끝나면 <code>make activate-index RUN=…</code>로 활성화합니다.
                </p>
              </section>
            )}

            <UsageSummary usage={data.usageSummary} />
          </>
        )}
      </div>
      {ingestTarget !== null && (
        <IngestConfirmDialog
          versionLabel={versionOf(ingestTarget, catalog)}
          pending={starting}
          onConfirm={startIngest}
          onClose={() => setIngestTarget(null)}
        />
      )}
    </div>
  )
}
