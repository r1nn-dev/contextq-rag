// "새 대화" confirmation dialog (design.md §4.2 새 대화 확인). Rendered once by the app layout.

import { useEffect, useRef } from 'react'
import { Icon } from '@/components/common/Icon'
import { resolveNewChat, useNewChatPrompt } from '@/hooks/newChatGuard'
import '@/styles/auth.css'

export function NewChatConfirm(): JSX.Element | null {
  const prompt = useNewChatPrompt()
  const cancelRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (prompt === null) return
    // focus the safe choice so a stray Enter does not discard the chat
    cancelRef.current?.focus()
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') resolveNewChat(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [prompt])

  if (prompt === null) return null
  return (
    <div className="modal-backdrop" onClick={() => resolveNewChat(false)}>
      <div
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="new-chat-title"
        onClick={(e) => e.stopPropagation()}
      >
        <Icon name="info" size={28} className="state-icon" />
        <h2 id="new-chat-title">새 대화를 시작할까요?</h2>
        <p>
          {prompt.lines.map((line, i) => (
            <span key={line}>
              {i > 0 && <br />}
              {line}
            </span>
          ))}
        </p>
        <button type="button" className="btn btn-primary btn-block" onClick={() => resolveNewChat(true)}>
          새 대화
        </button>
        <button ref={cancelRef} type="button" className="btn btn-outline btn-block" onClick={() => resolveNewChat(false)}>
          취소
        </button>
      </div>
    </div>
  )
}
