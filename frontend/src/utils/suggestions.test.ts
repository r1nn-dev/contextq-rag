import { describe, expect, it } from 'vitest'
import { EXAMPLE_QUESTIONS, pickQuestions } from './suggestions'

describe('pickQuestions', () => {
  it('returns the requested number of distinct questions from the pool', () => {
    const picked = pickQuestions(EXAMPLE_QUESTIONS, 3)
    expect(picked).toHaveLength(3)
    expect(new Set(picked).size).toBe(3)
    picked.forEach((q) => expect(EXAMPLE_QUESTIONS).toContain(q))
  })

  it('follows the random source', () => {
    const pool = ['a', 'b', 'c', 'd']
    expect(pickQuestions(pool, 2, () => 0)).toEqual(['a', 'b'])
    expect(pickQuestions(pool, 2, () => 0.99)).toEqual(['d', 'c'])
  })

  it('stays inside the pool when the random source returns 1', () => {
    expect(pickQuestions(['a', 'b'], 1, () => 1)).toEqual(['b'])
  })

  it('returns the whole pool when it is smaller than the count', () => {
    expect(pickQuestions(['a', 'b'], 3, () => 0)).toEqual(['a', 'b'])
    expect(pickQuestions([], 3)).toEqual([])
  })
})

describe('EXAMPLE_QUESTIONS', () => {
  it('holds full sentences without version names', () => {
    expect(EXAMPLE_QUESTIONS.length).toBeGreaterThanOrEqual(3)
    EXAMPLE_QUESTIONS.forEach((q) => {
      expect(q).toMatch(/[?.]$/)
      expect(q).not.toMatch(/v\d/)
    })
  })
})
