import { describe, expect, it } from 'vitest'
import { ApiError } from '@/api/http'
import { deleteFailure } from './conversationDelete'

describe('deleteFailure', () => {
  it('treats a missing conversation as already deleted', () => {
    expect(deleteFailure(new ApiError('CONVERSATION_NOT_FOUND', '대화를 찾을 수 없습니다.', 404))).toEqual({
      kind: 'gone',
    })
  })

  it('explains a busy conversation in terms of deleting', () => {
    expect(deleteFailure(new ApiError('CONVERSATION_BUSY', '이전 답변이 끝난 뒤 질문해주세요.', 409))).toEqual({
      kind: 'message',
      text: '답변이 끝난 뒤 삭제할 수 있습니다.',
    })
  })

  it('keeps the server message for other errors and a fallback for network ones', () => {
    expect(deleteFailure(new ApiError('RATE_LIMITED', '요청이 많습니다.', 429))).toEqual({
      kind: 'message',
      text: '요청이 많습니다.',
    })
    expect(deleteFailure(new TypeError('Failed to fetch')).kind).toBe('message')
  })
})
