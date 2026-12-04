// Account screen usage line (design.md §4.5 오늘 이용량, api-spec 1.5).

import type { DailyUsage } from '@/types/auth'
import { formatDateTime } from './format'

export interface UsageView {
  /** "12 / 100회" */
  count: string
  /** 0..1 for the bar */
  ratio: number
  /** limit reached: bar and text turn to the warning colour */
  atLimit: boolean
  /** "다음 초기화 2026-12-06 00:00" in local time */
  reset: string
}

export function usageView(usage: DailyUsage): UsageView {
  const limit = Math.max(usage.dailyLimit, 0)
  const used = Math.max(usage.usedToday, 0)
  return {
    count: `${used} / ${limit}회`,
    ratio: limit === 0 ? 1 : Math.min(used / limit, 1),
    atLimit: used >= limit,
    reset: `다음 초기화 ${formatDateTime(usage.resetsAt)}`,
  }
}
