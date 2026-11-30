import { describe, expect, it } from 'vitest'
import { ApiError, STREAM_INTERRUPTED } from '@/api/http'
import type { MetaEvent } from '@/types/sse'
import { applyEvent, cancelTurn, failTurn, type Turn } from './useSseQuery'

const waiting: Turn = {
  key: 'turn-1',
  question: '질문',
  request: { conversationId: null, question: '질문', mode: 'SINGLE', sourceKey: 'src', sourceKeyA: null, sourceKeyB: null },
  phase: 'waiting',
  meta: null,
  text: '',
  done: null,
  error: null,
}

const meta: MetaEvent = {
  event: 'meta',
  requestId: 'req-1',
  conversationId: 3,
  messageId: 9,
  sourceKey: 'src',
  noContext: false,
  sources: [],
}

describe('applyEvent (api-spec 부록 B)', () => {
  it('meta moves a waiting turn to streaming and keeps the sources', () => {
    const turn = applyEvent(waiting, meta)
    expect(turn.phase).toBe('streaming')
    expect(turn.meta).toBe(meta)
  })

  it('tokens append in order', () => {
    let turn = applyEvent(waiting, meta)
    for (const t of ['Lang', 'Chain', ' v1.x']) turn = applyEvent(turn, { event: 'token', t })
    expect(turn.text).toBe('LangChain v1.x')
    expect(turn.phase).toBe('streaming')
  })

  it('done ends the turn and keeps the streamed text', () => {
    const streamed = applyEvent(applyEvent(waiting, meta), { event: 'token', t: '답 [1]' })
    const turn = applyEvent(streamed, { event: 'done', status: 'COMPLETED', invalidCitations: [] })
    expect(turn.phase).toBe('done')
    expect(turn.text).toBe('답 [1]')
    expect(turn.done?.status).toBe('COMPLETED')
  })

  it('an error event fails the turn with the partial flag from the server', () => {
    const turn = applyEvent(applyEvent(waiting, meta), {
      event: 'error',
      code: 'LLM_ERROR',
      message: 'upstream',
      requestId: 'req-1',
      partial: true,
    })
    expect(turn.phase).toBe('failed')
    expect(turn.error).toEqual({ code: 'LLM_ERROR', message: 'upstream', partial: true, retryAfterSec: null })
  })
})

describe('cancelTurn', () => {
  it('marks a streaming turn as cancelled, partial when text arrived', () => {
    const turn = cancelTurn(applyEvent(waiting, meta), true)
    expect(turn.phase).toBe('failed')
    expect(turn.error).toMatchObject({ code: 'CANCELLED', partial: true })
  })

  it('leaves a turn that already ended unchanged', () => {
    const done = applyEvent(waiting, { event: 'done', status: 'NO_CONTEXT' })
    expect(cancelTurn(done, false)).toBe(done)
  })
})

describe('failTurn', () => {
  it('keeps the Retry-After seconds of a pre-stream HTTP error', () => {
    const turn = failTurn(waiting, new ApiError('RATE_LIMITED', '잠시 후', 429, [], 6), false)
    expect(turn.error).toEqual({ code: 'RATE_LIMITED', message: '잠시 후', partial: false, retryAfterSec: 6 })
  })

  it('records a dropped connection after some text as partial', () => {
    const turn = failTurn(applyEvent(waiting, meta), new ApiError(STREAM_INTERRUPTED, '끊김', 0), true)
    expect(turn.error).toMatchObject({ code: STREAM_INTERRUPTED, partial: true })
  })
})
