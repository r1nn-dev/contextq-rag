// "대화를 삭제할까요?" (design.md §4.2 대화 삭제, api-spec 4.3).

import { useEffect, useRef, useState } from 'react'
import { deleteConversation } from '@/api/conversations'
import { Icon } from '@/components/common/Icon'
import { deleteFailure } from '@/utils/conversationDelete'
import '@/styles/auth.css'

interface DeleteConversationDialogProps {
  conversationId: number
  /** deleted now, or already gone on the server: the caller drops it */
  onDeleted: () => void
  onClose: () => void
}

export function DeleteConversationDialog({ conversationId, onDeleted, onClose }: DeleteConversationDialogProps): JSX.Element {
  const cancelRef = useRef<HTMLButtonElement>(null)
  // callers pass inline handlers; keep the key listener from re-binding (and refocusing) each render
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  useEffect(() => {
    // focus the safe choice so a stray Enter does not delete (design.md §4.2)
    cancelRef.current?.focus()
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') closeRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const confirm = (): void => {
    setPending(true)
    setMessage(null)
    deleteConversation(conversationId)
      .then(onDeleted)
      .catch((err: unknown) => {
        const failure = deleteFailure(err)
        if (failure.kind === 'gone') onDeleted()
        else setMessage(failure.text)
      })
      .finally(() => setPending(false))
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-conversation-title"
        onClick={(e) => e.stopPropagation()}
      >
        <Icon name="trash" size={28} className="state-icon" />
        <h2 id="delete-conversation-title">대화를 삭제할까요?</h2>
        <p>삭제한 대화는 다시 볼 수 없습니다. 오늘 질문 횟수는 줄지 않습니다.</p>
        {message !== null && (
          <div className="form-alert" role="alert">
            {message}
          </div>
        )}
        <button type="button" className="btn btn-danger btn-block" onClick={confirm} disabled={pending}>
          {pending ? '삭제 중…' : '삭제'}
        </button>
        <button ref={cancelRef} type="button" className="btn btn-outline btn-block" onClick={onClose}>
          취소
        </button>
      </div>
    </div>
  )
}
