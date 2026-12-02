import { useEffect, useRef, type FormEvent, type KeyboardEvent } from 'react'
import { Icon } from '@/components/common/Icon'
import { QUESTION_MAX_LENGTH } from '@/types/chat'
import { isSendKey } from '@/utils/composerKeys'
import type { SnapshotHint } from '@/utils/snapshot'

/** Snapshot text whose commit SHA appears on hover (policy §7 스냅샷 표시). */
export function SnapshotHintText({ hint }: { hint: SnapshotHint }): JSX.Element {
  return (
    <span className="snapshot-hint" title={`커밋 ${hint.title}`}>
      {hint.text}
    </span>
  )
}

interface ComposerProps {
  placeholder: string
  disabled: boolean
  value: string
  onChange: (value: string) => void
  onSubmit: (question: string) => void
  onStop?: () => void
  streaming?: boolean
  autoFocus?: boolean
  /** 'center' before the first question (design.md §4.2), 'bottom' once a conversation is shown */
  placement?: 'center' | 'bottom'
  /** snapshot the next question will use (design.md §4.2 입력창 안내 줄) */
  snapshot?: SnapshotHint | null
}

export function Composer({
  placeholder,
  disabled,
  value,
  onChange,
  onSubmit,
  onStop,
  streaming = false,
  autoFocus = false,
  placement = 'bottom',
  snapshot = null,
}: ComposerProps): JSX.Element {
  const trimmed = value.trim()
  const tooLong = trimmed.length > QUESTION_MAX_LENGTH
  const canSend = !disabled && trimmed.length > 0 && !tooLong
  // set on send and released once the box is cleared, so two key events handled before
  // the parent re-renders cannot post the same question twice (design.md §4.3)
  const sentRef = useRef(false)
  useEffect(() => {
    if (value === '') sentRef.current = false
  }, [value])

  // the box is disabled while an answer streams and the browser drops its focus; give the cursor
  // back when it reopens unless the reader has moved on to something else (design.md §4.3)
  const boxRef = useRef<HTMLTextAreaElement>(null)
  const wasDisabled = useRef(disabled)
  useEffect(() => {
    if (wasDisabled.current && !disabled) {
      const active = document.activeElement
      if (active === null || active === document.body) boxRef.current?.focus()
    }
    wasDisabled.current = disabled
  }, [disabled])

  const submit = (e?: FormEvent): void => {
    e?.preventDefault()
    if (!canSend || sentRef.current) return
    sentRef.current = true
    onSubmit(trimmed)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>): void => {
    const native = e.nativeEvent
    if (isSendKey({ key: e.key, shiftKey: e.shiftKey, isComposing: native.isComposing, keyCode: native.keyCode })) {
      e.preventDefault()
      submit()
    }
  }

  return (
    <form className={placement === 'center' ? 'composer composer-center' : 'composer'} onSubmit={submit}>
      <div className="composer-box">
        <textarea
          ref={boxRef}
          rows={placement === 'center' ? 2 : 1}
          value={value}
          placeholder={placeholder}
          disabled={disabled}
          autoFocus={autoFocus}
          aria-label="질문 입력"
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={onKeyDown}
        />
        <div className="composer-bar">
          <span className={tooLong ? 'composer-count over' : 'composer-count'}>
            {trimmed.length > QUESTION_MAX_LENGTH - 100 ? `${trimmed.length}/${QUESTION_MAX_LENGTH}` : ''}
          </span>
          {streaming && onStop !== undefined ? (
            <button type="button" className="composer-send stop" onClick={onStop} aria-label="답변 중단">
              <Icon name="stop" size={14} />
            </button>
          ) : (
            <button type="submit" className="composer-send" disabled={!canSend} aria-label="질문 보내기">
              <Icon name="arrowUp" size={16} />
            </button>
          )}
        </div>
      </div>
      <div className="composer-hint">
        Enter로 보내기 · Shift+Enter 줄바꿈
        {snapshot !== null && (
          <>
            {' · '}
            <SnapshotHintText hint={snapshot} />
          </>
        )}
      </div>
    </form>
  )
}
