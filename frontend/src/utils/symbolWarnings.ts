// Symbol warning badge under an answer (design.md §4.2 심볼 경고, api-spec 3.1).

import type { SymbolWarning } from '@/types/sse'

export interface SymbolWarningView {
  summary: string
  items: { symbol: string; note: string }[]
}

/** null when there is nothing to show (no field or an empty list). */
export function symbolWarningView(
  warnings: readonly SymbolWarning[] | undefined,
  labelOf: (sourceKey: string) => string,
): SymbolWarningView | null {
  if (warnings === undefined || warnings.length === 0) return null
  return {
    summary: `이 버전 문서에서 확인되지 않은 API ${warnings.length}개`,
    items: warnings.map((w) => ({
      symbol: w.symbol,
      note:
        w.foundIn.length > 0 ? `${w.foundIn.map(labelOf).join('·')} 문서에 있음` : '어느 버전 문서에도 없음',
    })),
  }
}
