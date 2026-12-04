// What the delete dialog does with a failed delete (design.md §4.2 대화 삭제, api-spec 4.3).

import { ApiError } from '@/api/http'

export type DeleteFailure =
  /** already deleted or not ours (INV-14): drop it from the list and close */
  | { kind: 'gone' }
  /** keep the dialog open with this text */
  | { kind: 'message'; text: string }

export function deleteFailure(err: unknown): DeleteFailure {
  if (err instanceof ApiError) {
    if (err.code === 'CONVERSATION_NOT_FOUND') return { kind: 'gone' }
    // the server text speaks about questions; say what blocks the delete instead
    if (err.code === 'CONVERSATION_BUSY') return { kind: 'message', text: '답변이 끝난 뒤 삭제할 수 있습니다.' }
    return { kind: 'message', text: err.message }
  }
  return { kind: 'message', text: '대화를 삭제하지 못했습니다. 잠시 후 다시 시도해주세요.' }
}
