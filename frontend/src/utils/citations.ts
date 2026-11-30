// Which sources the answer actually cites (policy §5.3: computed on screen from [n] in the
// answer, no event contract change). Uses the renderer's parser, so code is never counted.

import type { Citation, CompareResult, DoneEvent } from '@/types/sse'
import { parseBlocks, parseInline } from './markdown'

/** Ranks cited in answer prose, as strings ("1", "A2"). Code blocks and inline code are skipped. */
export function citedRanks(text: string): Set<string> {
  const ranks = new Set<string>()
  for (const block of parseBlocks(text)) {
    if (block.kind === 'code') continue
    const lines = 'items' in block ? block.items : [block.text]
    for (const line of lines) {
      for (const part of parseInline(line)) {
        if (part.kind === 'cite') part.ranks.forEach((rank) => ranks.add(rank))
      }
    }
  }
  return ranks
}

/** Ranks cited by a compare result: both summaries, the change rows and their citation lists. */
export function compareCitedRanks(result: CompareResult): Set<string> {
  const ranks = new Set<string>()
  const add = (values: Iterable<Citation | string>): void => {
    for (const value of values) ranks.add(String(value))
  }
  for (const side of [result.version_a, result.version_b]) {
    add(side.citations)
    add(citedRanks(side.summary))
  }
  for (const change of result.changes) {
    add(change.citations_a)
    add(change.citations_b)
    add(citedRanks(`${change.a}\n\n${change.b}`))
  }
  return ranks
}

/**
 * Cited ranks of a finished answer, or null when sources should stay one list:
 * while streaming (citations are still arriving) or when the answer cites nothing.
 * Invalid citations (done.invalidCitations, INV-08) are not counted.
 */
export function finishedCitedRanks(text: string, done: DoneEvent | null): Set<string> | null {
  if (done === null) return null
  const ranks = done.compareResult ? compareCitedRanks(done.compareResult) : citedRanks(text)
  for (const invalid of done.invalidCitations ?? []) ranks.delete(String(invalid))
  return ranks.size > 0 ? ranks : null
}
