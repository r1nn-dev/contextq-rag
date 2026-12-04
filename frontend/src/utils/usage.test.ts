import { describe, expect, it } from 'vitest'
import { usageView } from './usage'

const RESETS = '2026-12-05T15:00:00Z'

describe('usageView', () => {
  it('shows count, ratio and the next reset', () => {
    const view = usageView({ dailyLimit: 100, usedToday: 12, resetsAt: RESETS })

    expect(view.count).toBe('12 / 100회')
    expect(view.ratio).toBeCloseTo(0.12)
    expect(view.atLimit).toBe(false)
    expect(view.reset).toMatch(/^다음 초기화 \d{4}-\d{2}-\d{2} \d{2}:\d{2}$/)
  })

  it('marks the limit and caps the bar at full', () => {
    expect(usageView({ dailyLimit: 100, usedToday: 100, resetsAt: RESETS }).atLimit).toBe(true)
    // compare questions count 2, so the sum can pass the limit by one
    const over = usageView({ dailyLimit: 100, usedToday: 101, resetsAt: RESETS })
    expect(over.ratio).toBe(1)
    expect(over.atLimit).toBe(true)
  })

  it('treats a zero limit as full', () => {
    expect(usageView({ dailyLimit: 0, usedToday: 0, resetsAt: RESETS })).toMatchObject({ ratio: 1, atLimit: true })
  })
})
