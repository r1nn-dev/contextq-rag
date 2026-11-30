import { describe, expect, it } from 'vitest'
import type { CompareResult, DoneEvent } from '@/types/sse'
import { citedRanks, compareCitedRanks, finishedCitedRanks } from './citations'

const done = (extra: Partial<DoneEvent> = {}): DoneEvent => ({ event: 'done', status: 'COMPLETED', ...extra })

describe('citedRanks', () => {
  it('collects single, grouped and list citations', () => {
    const text = 'LangChain v1.x 기준\n\n도구는 [1]로 만든다 [2, 3].\n\n- 항목 [5]\n\n### 정리 [1]'
    expect([...citedRanks(text)].sort()).toEqual(['1', '2', '3', '5'])
  })

  it('skips brackets in code blocks and inline code', () => {
    const text = '`items[4]`처럼 쓴다 [1].\n```python\nx = a[2]\n```\n~~~\nb[3]\n~~~'
    expect([...citedRanks(text)]).toEqual(['1'])
  })
})

describe('compareCitedRanks', () => {
  it('reads summaries, change rows and citation lists', () => {
    const result: CompareResult = {
      version_a: { summary: 'run()을 쓴다 [A1].', citations: ['A1'], no_evidence: false },
      version_b: { summary: 'invoke()를 쓴다 [B2, B3].', citations: ['B2'], no_evidence: false },
      changes: [{ aspect: '실행', a: 'run() [A4]', b: 'invoke()', citations_a: ['A4'], citations_b: ['B5'] }],
    }
    expect([...compareCitedRanks(result)].sort()).toEqual(['A1', 'A4', 'B2', 'B3', 'B5'])
  })
})

describe('finishedCitedRanks', () => {
  it('returns null while the answer is still streaming', () => {
    expect(finishedCitedRanks('답 [1]', null)).toBeNull()
  })

  it('returns null when the answer cites nothing, so the panel stays one list', () => {
    expect(finishedCitedRanks('인용이 없는 답', done())).toBeNull()
  })

  it('drops invalid citations (INV-08)', () => {
    const ranks = finishedCitedRanks('답 [1] [9]', done({ invalidCitations: [9] }))
    expect(ranks).toEqual(new Set(['1']))
  })
})
