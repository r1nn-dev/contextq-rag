import { describe, expect, it } from 'vitest'
import type { AssistantMessage, AssistantStatus, ConversationDetail, Message } from '@/types/conversation'
import { turnsFromDetail } from './savedTurns'

function user(messageId: number, content: string): Message {
  return { messageId, role: 'USER', content, createdAt: '2026-11-30T00:00:00Z' }
}

function assistant(messageId: number, status: AssistantStatus, extra: Partial<AssistantMessage> = {}): Message {
  return {
    messageId,
    role: 'ASSISTANT',
    content: '답변 [1]',
    status,
    statusReason: null,
    requestId: `req-${messageId}`,
    rewrittenQuery: null,
    snapshot: { versionLabel: 'v1.x', commitSha: 'e4f5a6b7c8', ingestedAt: '2026-10-05' },
    usage: null,
    latency: null,
    sources: [
      { rank: 1, headingPath: 'A > B', permalink: 'https://example.com/a', siteUrl: 'https://example.com', similarity: 0.8 },
    ],
    createdAt: '2026-11-30T00:00:00Z',
    updatedAt: '2026-11-30T00:00:00Z',
    ...extra,
  }
}

function detail(messages: Message[], extra: Partial<ConversationDetail> = {}): ConversationDetail {
  return {
    conversationId: 7,
    title: '대화',
    mode: 'SINGLE',
    sourceKey: 'src_b',
    sourceKeyA: null,
    sourceKeyB: null,
    status: 'OPEN',
    messageCount: messages.length,
    createdAt: '2026-11-30T00:00:00Z',
    updatedAt: '2026-11-30T00:00:00Z',
    messages,
    ...extra,
  }
}

describe('turnsFromDetail', () => {
  it('turns a finished answer into a done turn with its snapshot', () => {
    const [turn] = turnsFromDetail(detail([user(1, '질문'), assistant(2, 'COMPLETED')]))

    expect(turn.phase).toBe('done')
    expect(turn.question).toBe('질문')
    expect(turn.text).toBe('답변 [1]')
    expect(turn.done?.status).toBe('COMPLETED')
    expect(turn.meta?.sourceKey).toBe('src_b')
    expect(turn.meta?.commitSha).toBe('e4f5a6b7c8')
    expect(turn.meta?.ingestedAt).toBe('2026-10-05')
    expect(turn.meta?.sources?.[0].rank).toBe(1)
  })

  it.each(['PENDING', 'STREAMING', 'PROCESSING'] as const)('marks a %s answer as in progress without retry', (status) => {
    const [turn] = turnsFromDetail(detail([user(1, '질문'), assistant(2, status, { content: '부분' })]))

    expect(turn.phase).toBe('failed')
    expect(turn.done).toBeNull()
    expect(turn.error).toMatchObject({ code: 'IN_PROGRESS', partial: true })
  })

  it('keeps a last question without an answer as an unsaved turn', () => {
    const turns = turnsFromDetail(detail([user(1, '첫 질문'), assistant(2, 'COMPLETED'), user(3, '두 번째 질문')]))

    expect(turns).toHaveLength(2)
    expect(turns[1]).toMatchObject({ question: '두 번째 질문', phase: 'failed', meta: null, text: '' })
    expect(turns[1].error?.code).toBe('IN_PROGRESS')
  })

  it('sets noContext for a NO_CONTEXT answer', () => {
    const [turn] = turnsFromDetail(
      detail([user(1, '양자 컴퓨팅'), assistant(2, 'NO_CONTEXT', { content: '', statusReason: 'LOW_SIMILARITY', sources: [] })]),
    )

    expect(turn.meta?.noContext).toBe(true)
    expect(turn.done?.statusReason).toBe('LOW_SIMILARITY')
  })

  it('uses rankLabel for compare citations and fills both snapshots', () => {
    const compare = detail(
      [
        user(1, '비교 질문'),
        assistant(2, 'COMPLETED', {
          content: '',
          snapshot: { commitShaA: 'aaaa111', ingestedAtA: '2026-10-28', commitShaB: 'bbbb222', ingestedAtB: '2026-10-30' },
          sources: [
            { rank: 1, rankLabel: 'A1', headingPath: 'a', permalink: 'p', siteUrl: 's', similarity: 0.9 },
            { rank: 2, rankLabel: 'B1', headingPath: 'b', permalink: 'p', siteUrl: 's', similarity: 0.8 },
          ],
          compareResult: {
            version_a: { summary: '요약 [A1]', citations: ['A1'], no_evidence: false },
            version_b: { summary: '요약 [B1]', citations: ['B1'], no_evidence: false },
            changes: [],
          },
        }),
      ],
      { mode: 'COMPARE', sourceKey: null, sourceKeyA: 'src_a', sourceKeyB: 'src_b' },
    )

    const [turn] = turnsFromDetail(compare)

    expect(turn.meta?.sources?.map((s) => s.rank)).toEqual(['A1', 'B1'])
    expect(turn.meta).toMatchObject({
      sourceKeyA: 'src_a',
      sourceKeyB: 'src_b',
      commitShaA: 'aaaa111',
      commitShaB: 'bbbb222',
      ingestedAtA: '2026-10-28',
      ingestedAtB: '2026-10-30',
    })
    expect(turn.meta?.commitSha).toBeUndefined()
    expect(turn.done?.compareResult?.version_a.summary).toBe('요약 [A1]')
  })

  it('keeps integer ranks in a single conversation even when a rank arrives as a string', () => {
    const [turn] = turnsFromDetail(
      detail([
        user(1, '질문'),
        assistant(2, 'COMPLETED', {
          sources: [{ rank: '3', headingPath: 'a', permalink: 'p', siteUrl: 's', similarity: 0.7 }],
        }),
      ]),
    )

    expect(turn.meta?.sources?.[0].rank).toBe(3)
  })
})
