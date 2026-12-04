import { describe, expect, it } from 'vitest'
import { ApiError } from '@/api/http'
import type { AdminSourceStatus, IngestRunStatus } from '@/types/admin'
import { anyInProgress, ingestErrorMessage, isInProgress, STAGE_LABEL } from './ingest'

function source(...statuses: IngestRunStatus[]): AdminSourceStatus {
  return {
    sourceKey: 'langchain_v1x',
    displayName: 'LangChain v1.x',
    enabled: true,
    activeRun: null,
    recentRuns: statuses.map((status, i) => ({ ingestRunId: i + 1, status, startedAt: null })),
  }
}

describe('ingest progress', () => {
  it('counts collecting and restoring stages as in progress', () => {
    for (const s of ['PENDING', 'COLLECTING', 'PROCESSING', 'EMBEDDING', 'VALIDATING', 'RESTORING'] as const) {
      expect(isInProgress(s)).toBe(true)
      expect(STAGE_LABEL[s]).toBeDefined()
    }
    for (const s of ['READY', 'ACTIVE', 'SUPERSEDED', 'PURGED', 'FAILED'] as const) {
      expect(isInProgress(s)).toBe(false)
    }
  })

  it('blocks every source while any run is in progress', () => {
    expect(anyInProgress([source('ACTIVE', 'FAILED'), source('ACTIVE')])).toBe(false)
    expect(anyInProgress([source('ACTIVE'), source('EMBEDDING', 'ACTIVE')])).toBe(true)
  })
})

describe('ingestErrorMessage', () => {
  it('explains the trigger errors in screen words', () => {
    expect(ingestErrorMessage(new ApiError('INGEST_IN_PROGRESS', 'x', 409))).toContain('진행 중인 수집')
    expect(ingestErrorMessage(new ApiError('FORBIDDEN_IN_PROFILE', 'x', 403))).toContain('이 환경')
    expect(ingestErrorMessage(new ApiError('AI_UNAVAILABLE', 'x', 503))).toContain('수집이 켜져')
    expect(ingestErrorMessage(new ApiError('SOURCE_NOT_FOUND', '선택한 문서 버전을 찾을 수 없습니다.', 404))).toBe(
      '선택한 문서 버전을 찾을 수 없습니다.',
    )
    expect(ingestErrorMessage(new TypeError('Failed to fetch'))).toContain('시작하지 못했습니다')
  })
})
