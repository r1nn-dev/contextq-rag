// Lightweight renderer for answer text. Builds React elements only (no HTML injection),
// supporting what answers use: code fences, inline code, bold, lists, headings and
// citations [n] / [n, m] / [A1, A2] (policy §7 인용 규칙). Parsing lives in utils/markdown.

import { Fragment, type ReactNode } from 'react'
import { parseBlocks, parseInline } from '@/utils/markdown'

export interface CitationContext {
  /** ranks present in meta.sources, as strings */
  valid: ReadonlySet<string>
  /** done.invalidCitations, as strings */
  invalid: ReadonlySet<string>
  onSelect: (rank: string) => void
}

function renderCite(rank: string, key: string, cite: CitationContext): ReactNode {
  const usable = cite.valid.has(rank) && !cite.invalid.has(rank)
  // out-of-range or invalidated numbers render inactive (INV-08)
  return usable ? (
    <button key={key} type="button" className="cite" onClick={() => cite.onSelect(rank)}>
      [{rank}]
    </button>
  ) : (
    <span key={key} className="cite cite-invalid" title="확인되지 않은 인용 번호">
      [{rank}]
    </span>
  )
}

function renderInline(text: string, cite: CitationContext): ReactNode[] {
  return parseInline(text).map((part, i) => {
    switch (part.kind) {
      case 'code':
        return <code key={i}>{part.text}</code>
      case 'bold':
        return <strong key={i}>{part.text}</strong>
      // a group [1, 2] becomes one marker per number so each opens its own source
      case 'cite':
        return <Fragment key={i}>{part.ranks.map((rank, j) => renderCite(rank, `${i}-${j}`, cite))}</Fragment>
      default:
        return <Fragment key={i}>{part.text}</Fragment>
    }
  })
}

export function Markdown({ text, cite }: { text: string; cite: CitationContext }): JSX.Element {
  return (
    <div className="md">
      {parseBlocks(text).map((block, i) => {
        switch (block.kind) {
          case 'code':
            return (
              <pre key={i} className="md-code" data-lang={block.lang || undefined}>
                <code>{block.text}</code>
              </pre>
            )
          case 'h':
            return (
              <p key={i} className="md-h">
                {renderInline(block.text, cite)}
              </p>
            )
          case 'ul':
          case 'ol': {
            const List = block.kind
            return (
              <List key={i}>
                {block.items.map((item, j) => (
                  <li key={j}>{renderInline(item, cite)}</li>
                ))}
              </List>
            )
          }
          default:
            return <p key={i}>{renderInline(block.text, cite)}</p>
        }
      })}
    </div>
  )
}
