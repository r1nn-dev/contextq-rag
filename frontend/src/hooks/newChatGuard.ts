// "새 대화" confirmation (design.md §4.2 새 대화 확인).
//
// The buttons live outside the chat page (sidebar, folded rail) while only the chat page knows
// whether something would be lost, so the page registers a guard and every button asks it.

import { useSyncExternalStore } from 'react'

// "이후" because logging in does not carry this chat over (policy §1.3 로그인 시 이관)
export const GUEST_LOSS_MESSAGE =
  '지금 대화는 저장되지 않아 새 대화를 시작하면 다시 볼 수 없습니다. 로그인하면 이후 대화가 저장됩니다.'
export const STREAM_STOP_MESSAGE = '생성 중인 답변이 중단됩니다.'

export interface NewChatState {
  isGuest: boolean
  questionCount: number
  busy: boolean
}

/** Lines to show before leaving, or empty when nothing is lost (a member's finished chat is saved). */
export function newChatWarning({ isGuest, questionCount, busy }: NewChatState): string[] {
  const lines: string[] = []
  if (busy) lines.push(STREAM_STOP_MESSAGE)
  if (isGuest && questionCount > 0) lines.push(GUEST_LOSS_MESSAGE)
  return lines
}

export interface NewChatPrompt {
  lines: string[]
  proceed: () => void
}

let guard: (() => string[]) | null = null
let pending: NewChatPrompt | null = null
const listeners = new Set<() => void>()

function emit(): void {
  listeners.forEach((l) => l())
}

/** Set by the chat page while it is shown; null when it unmounts. */
export function setNewChatGuard(next: (() => string[]) | null): void {
  guard = next
}

/** Runs `go` at once, or opens the confirmation when the chat page reports a loss. */
export function requestNewChat(go: () => void): void {
  const lines = guard?.() ?? []
  if (lines.length === 0) {
    go()
    return
  }
  pending = { lines, proceed: go }
  emit()
}

export function resolveNewChat(confirmed: boolean): void {
  const prompt = pending
  pending = null
  emit()
  if (confirmed) prompt?.proceed()
}

export function useNewChatPrompt(): NewChatPrompt | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => pending,
  )
}
