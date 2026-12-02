import { describe, expect, it } from 'vitest'
import { errorGuide } from './errorGuide'

describe('errorGuide (policy §9.2 클라이언트 처리)', () => {
  it.each([
    ['RATE_LIMITED', 'wait'],
    ['CONCURRENT_STREAM_LIMIT', 'wait'],
    ['AI_BUSY', 'wait'],
    ['AI_UNAVAILABLE', 'wait'],
    ['LLM_ERROR', 'now'],
    ['COMPARE_PARSE_ERROR', 'now'],
    ['UPSTREAM_TIMEOUT', 'now'],
    ['DAILY_QUOTA_EXCEEDED', 'none'],
    ['CONVERSATION_FULL', 'none'],
    ['SOURCE_UNAVAILABLE', 'none'],
    ['INDEX_NOT_ACTIVE', 'none'],
    ['GUEST_QUOTA_EXCEEDED', 'login'],
    ['GUEST_MODE_NOT_ALLOWED', 'login'],
  ])('%s → %s', (code, retry) => {
    expect(errorGuide(code, 'server').retry).toBe(retry)
  })

  it('never puts the code itself in the message', () => {
    const guide = errorGuide('LLM_ERROR', 'LLM_ERROR: upstream 502')
    expect(guide.message).not.toContain('LLM_ERROR')
  })

  it('does not repeat the guest limit text that the dialog and banner already show', () => {
    for (const code of ['GUEST_QUOTA_EXCEEDED', 'GUEST_SESSION_LIMIT']) {
      expect(errorGuide(code, '').message).toBe('이 질문은 처리하지 않았습니다.')
    }
  })

  it('states the daily limit instead of "unlimited"', () => {
    expect(errorGuide('DAILY_QUOTA_EXCEEDED', '').message).toContain('하루 100회')
  })

  it('keeps the message of client-only codes and blocks their retry', () => {
    expect(errorGuide('IN_PROGRESS', '답변을 생성하는 중입니다.')).toEqual({
      message: '답변을 생성하는 중입니다.',
      retry: 'none',
    })
  })

  it('falls back to the server message and allows a retry for unknown codes', () => {
    expect(errorGuide('SOMETHING_NEW', '처리하지 못했습니다.')).toEqual({ message: '처리하지 못했습니다.', retry: 'now' })
  })
})
