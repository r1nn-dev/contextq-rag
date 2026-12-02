// Compare result (design.md §4.2 비교 결과): one summary card per version side by side, then a
// "달라진 점" card with the change table. Cards are separated by spacing, not nested borders.

import type { VersionTone } from '@/hooks/useSources'
import type { CompareResult, CompareSide } from '@/types/sse'
import { Markdown, type CitationContext } from './Markdown'

export interface CompareSideInfo {
  label: string
  tone: VersionTone
  sourceCount: number
}

function citeList(citations: readonly (string | number)[]): string {
  return citations.map((c) => `[${String(c)}]`).join('')
}

function SideCard({ side, info, cite }: { side: CompareSide; info: CompareSideInfo; cite: CitationContext }): JSX.Element {
  return (
    <section className="compare-card">
      <header className="compare-card-head">
        <span className={`tag ${info.tone}`}>{info.label}</span>
        <span className="compare-count">참고 문서 {info.sourceCount}개</span>
      </header>
      <div className="compare-card-body">
        {side.no_evidence ? (
          <p className="compare-empty">해당 버전 문서에서 근거를 찾지 못했습니다.</p>
        ) : (
          <Markdown text={side.summary} cite={cite} />
        )}
      </div>
    </section>
  )
}

interface CompareResultViewProps {
  result: CompareResult
  a: CompareSideInfo
  b: CompareSideInfo
  cite: CitationContext
}

export function CompareResultView({ result, a, b, cite }: CompareResultViewProps): JSX.Element {
  const oneSided = result.version_a.no_evidence || result.version_b.no_evidence
  return (
    <div className="compare">
      <div className="compare-grid">
        <SideCard side={result.version_a} info={a} cite={cite} />
        <SideCard side={result.version_b} info={b} cite={cite} />
      </div>

      {result.changes.length > 0 ? (
        <section className="compare-card">
          <header className="compare-card-head">
            <h3 className="compare-title">달라진 점</h3>
            <span className="compare-count">{result.changes.length}개</span>
          </header>
          <table className="compare-changes">
            <thead>
              <tr>
                <th scope="col">항목</th>
                <th scope="col">{a.label}</th>
                <th scope="col">{b.label}</th>
              </tr>
            </thead>
            <tbody>
              {result.changes.map((change) => (
                <tr key={change.aspect}>
                  <th scope="row">{change.aspect}</th>
                  <td>
                    <Markdown text={`${change.a} ${citeList(change.citations_a)}`} cite={cite} />
                  </td>
                  <td>
                    <Markdown text={`${change.b} ${citeList(change.citations_b)}`} cite={cite} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : (
        oneSided && <p className="faint compare-note">한쪽 버전에 근거가 없어 달라진 점 목록은 만들지 않았습니다.</p>
      )}
    </div>
  )
}
