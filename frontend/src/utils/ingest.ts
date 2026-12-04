// Re-ingest progress on the admin index screen (design.md §4.6, policy §10.1).

import { ApiError } from '@/api/http'
import type { AdminSourceStatus, IngestRunStatus } from '@/types/admin'

/** Collecting or restoring: the run is not finished yet (api-spec 부록 C.3). */
const IN_PROGRESS: ReadonlySet<IngestRunStatus> = new Set([
  'PENDING',
  'COLLECTING',
  'PROCESSING',
  'EMBEDDING',
  'VALIDATING',
  'RESTORING',
])

export const STAGE_LABEL: Partial<Record<IngestRunStatus, string>> = {
  PENDING: '대기',
  COLLECTING: '수집 중',
  PROCESSING: '청킹 중',
  EMBEDDING: '임베딩 중',
  VALIDATING: '검증 중',
  RESTORING: '복원 중',
}

export function isInProgress(status: IngestRunStatus): boolean {
  return IN_PROGRESS.has(status)
}

/** Any source has a run in progress: ai-server runs one ingest at a time, so every button waits. */
export function anyInProgress(sources: readonly AdminSourceStatus[]): boolean {
  return sources.some((s) => s.recentRuns.some((r) => isInProgress(r.status)))
}

export function ingestErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    switch (err.code) {
      case 'INGEST_IN_PROGRESS':
        return '진행 중인 수집이 있습니다. 끝난 뒤 다시 시도해주세요.'
      case 'FORBIDDEN_IN_PROFILE':
        return '이 환경에서는 화면에서 재수집할 수 없습니다.'
      case 'AI_UNAVAILABLE':
        return 'ai-server에서 수집을 실행할 수 없습니다. 수집이 켜져 있는지 확인하세요.'
      default:
        return err.message
    }
  }
  return '재수집을 시작하지 못했습니다. 잠시 후 다시 시도해주세요.'
}
