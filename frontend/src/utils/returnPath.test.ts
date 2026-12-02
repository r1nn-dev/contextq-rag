import { describe, expect, it } from 'vitest'
import { returnPath } from './returnPath'

describe('returnPath', () => {
  it('keeps an in-app path saved by the auth guard', () => {
    expect(returnPath({ from: '/history' })).toBe('/history')
    expect(returnPath({ from: '/admin/users' })).toBe('/admin/users')
  })

  it('falls back to /chat without a saved path', () => {
    expect(returnPath(null)).toBe('/chat')
    expect(returnPath({ from: 42 })).toBe('/chat')
  })

  it('rejects paths a browser reads as another origin', () => {
    expect(returnPath({ from: '//evil.example/x' })).toBe('/chat')
    expect(returnPath({ from: '/\\evil.example/x' })).toBe('/chat')
    expect(returnPath({ from: 'https://evil.example' })).toBe('/chat')
    expect(returnPath({ from: 'history' })).toBe('/chat')
  })
})
