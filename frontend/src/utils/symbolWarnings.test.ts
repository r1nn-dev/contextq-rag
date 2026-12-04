import { describe, expect, it } from 'vitest'
import { symbolWarningView } from './symbolWarnings'

const label = (key: string): string => ({ langchain_v03: 'v0.3', langchain_v1x: 'v1.x' })[key] ?? key

describe('symbolWarningView', () => {
  it('shows nothing for a missing field or an empty list', () => {
    expect(symbolWarningView(undefined, label)).toBeNull()
    expect(symbolWarningView([], label)).toBeNull()
  })

  it('counts the symbols and names the versions that have them', () => {
    const view = symbolWarningView(
      [
        { symbol: 'AgentExecutor', foundIn: ['langchain_v03'] },
        { symbol: 'MadeUp', foundIn: [] },
      ],
      label,
    )

    expect(view?.summary).toBe('이 버전 문서에서 확인되지 않은 API 2개')
    expect(view?.items).toEqual([
      { symbol: 'AgentExecutor', note: 'v0.3 문서에 있음' },
      { symbol: 'MadeUp', note: '어느 버전 문서에도 없음' },
    ])
  })

  it('joins several versions and falls back to the key', () => {
    const view = symbolWarningView([{ symbol: 'X', foundIn: ['langchain_v03', 'langchain_v2x'] }], label)
    expect(view?.items[0].note).toBe('v0.3·langchain_v2x 문서에 있음')
  })
})
