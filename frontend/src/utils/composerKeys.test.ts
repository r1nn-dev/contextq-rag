import { describe, expect, it } from 'vitest'
import { isSendKey, type KeyInput } from './composerKeys'

const key = (over: Partial<KeyInput> = {}): KeyInput => ({
  key: 'Enter',
  shiftKey: false,
  isComposing: false,
  keyCode: 13,
  ...over,
})

describe('isSendKey (design.md §4.3)', () => {
  it('sends on a plain Enter', () => {
    expect(isSendKey(key())).toBe(true)
  })

  it('adds a line on Shift+Enter', () => {
    expect(isSendKey(key({ shiftKey: true }))).toBe(false)
  })

  it('ignores the Enter that commits a Korean composition', () => {
    expect(isSendKey(key({ isComposing: true, keyCode: 229 }))).toBe(false)
  })

  it('ignores an IME key reported only by keyCode 229 (Safari)', () => {
    expect(isSendKey(key({ keyCode: 229 }))).toBe(false)
  })

  it('sends once on the plain Enter that follows the commit (Chrome sends both)', () => {
    const presses = [key({ isComposing: true, keyCode: 229 }), key()]
    expect(presses.filter(isSendKey)).toHaveLength(1)
  })

  it('ignores other keys', () => {
    expect(isSendKey(key({ key: 'a', keyCode: 65 }))).toBe(false)
  })
})
