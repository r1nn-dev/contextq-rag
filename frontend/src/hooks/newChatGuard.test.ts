import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  GUEST_LOSS_MESSAGE,
  STREAM_STOP_MESSAGE,
  newChatWarning,
  requestNewChat,
  resolveNewChat,
  setNewChatGuard,
} from './newChatGuard'

describe('newChatWarning', () => {
  it('asks nothing for a member whose answer is finished (the chat is saved)', () => {
    expect(newChatWarning({ isGuest: false, questionCount: 3, busy: false })).toEqual([])
  })

  it('asks nothing for an empty guest chat', () => {
    expect(newChatWarning({ isGuest: true, questionCount: 0, busy: false })).toEqual([])
  })

  it('warns a guest with at least one question', () => {
    expect(newChatWarning({ isGuest: true, questionCount: 1, busy: false })).toEqual([GUEST_LOSS_MESSAGE])
  })

  it('warns anyone while an answer is being generated', () => {
    expect(newChatWarning({ isGuest: false, questionCount: 1, busy: true })).toEqual([STREAM_STOP_MESSAGE])
    expect(newChatWarning({ isGuest: true, questionCount: 1, busy: true })).toEqual([
      STREAM_STOP_MESSAGE,
      GUEST_LOSS_MESSAGE,
    ])
  })
})

describe('requestNewChat', () => {
  afterEach(() => setNewChatGuard(null))

  it('goes at once without a guard or a loss', () => {
    const go = vi.fn()
    requestNewChat(go)
    setNewChatGuard(() => [])
    requestNewChat(go)
    expect(go).toHaveBeenCalledTimes(2)
  })

  it('waits for the confirmation and goes only when confirmed', () => {
    setNewChatGuard(() => [GUEST_LOSS_MESSAGE])
    const go = vi.fn()

    requestNewChat(go)
    expect(go).not.toHaveBeenCalled()
    resolveNewChat(false)
    expect(go).not.toHaveBeenCalled()

    requestNewChat(go)
    resolveNewChat(true)
    expect(go).toHaveBeenCalledTimes(1)
  })
})
