// Error code → Korean guidance and retry behaviour (policy §9.2 "클라이언트 처리").
// Codes are never shown on screen (docs/ui/design.md §1-5).

/** now: retry button / wait: retry after Retry-After / none: no retry / login: login link */
export type RetryKind = 'now' | 'wait' | 'none' | 'login'

export interface ErrorGuide {
  message: string
  retry: RetryKind
}

const GUIDES: Record<string, ErrorGuide> = {
  // retry after waiting
  RATE_LIMITED: { message: '질문이 너무 잦습니다. 잠시 기다린 뒤 다시 질문해주세요.', retry: 'wait' },
  CONCURRENT_STREAM_LIMIT: {
    message: '다른 답변을 아직 만들고 있습니다. 그 답변이 끝난 뒤 다시 질문해주세요.',
    retry: 'wait',
  },
  CONVERSATION_BUSY: {
    message: '이 대화의 이전 답변을 아직 만들고 있습니다. 잠시 후 다시 질문해주세요.',
    retry: 'wait',
  },
  AI_BUSY: { message: '지금은 질문이 많아 답변을 만들 수 없습니다. 잠시 후 다시 질문해주세요.', retry: 'wait' },
  AI_UNAVAILABLE: { message: '답변 서버에 연결하지 못했습니다. 잠시 후 다시 질문해주세요.', retry: 'wait' },
  // retry right away
  LLM_ERROR: { message: '답변을 만드는 중 오류가 발생했습니다. 다시 질문해주세요.', retry: 'now' },
  COMPARE_PARSE_ERROR: { message: '비교 결과를 정리하지 못했습니다. 다시 질문해주세요.', retry: 'now' },
  UPSTREAM_TIMEOUT: { message: '답변이 제한 시간 안에 시작되지 않았습니다. 다시 질문해주세요.', retry: 'now' },
  NETWORK_ERROR: { message: '서버에 연결하지 못했습니다. 네트워크를 확인한 뒤 다시 질문해주세요.', retry: 'now' },
  STREAM_INTERRUPTED: { message: '답변을 받는 중 연결이 끊어졌습니다. 다시 질문해주세요.', retry: 'now' },
  CANCELLED: { message: '답변 생성을 중단했습니다.', retry: 'now' },
  // no retry: the same request fails again
  DAILY_QUOTA_EXCEEDED: {
    message: '오늘 질문 한도(하루 100회)를 모두 사용했습니다. 한국 시간 자정이 지나면 다시 질문할 수 있습니다.',
    retry: 'none',
  },
  CONVERSATION_FULL: {
    message: '이 대화는 메시지 100개에 도달했습니다. 새 대화에서 이어서 질문해주세요.',
    retry: 'none',
  },
  SOURCE_UNAVAILABLE: {
    message: '이 버전은 더 이상 질문할 수 없습니다. 지난 대화는 읽기 전용으로 볼 수 있습니다.',
    retry: 'none',
  },
  INVALID_REQUEST: { message: '질문을 처리할 수 없습니다. 질문 내용을 확인해주세요.', retry: 'none' },
  INDEX_NOT_ACTIVE: { message: '문서 인덱스를 쓸 수 없어 답변하지 못했습니다. 관리자에게 알려주세요.', retry: 'none' },
  EMBEDDING_MODEL_MISMATCH: {
    message: '문서 인덱스 설정 오류로 답변하지 못했습니다. 관리자에게 알려주세요.',
    retry: 'none',
  },
  // guests: log in to continue. The login dialog and the top banner explain the limit, so the
  // card only says what happened to this question (design.md §4.2 게스트 안내)
  GUEST_QUOTA_EXCEEDED: { message: '이 질문은 처리하지 않았습니다.', retry: 'login' },
  GUEST_SESSION_LIMIT: { message: '이 질문은 처리하지 않았습니다.', retry: 'login' },
  GUEST_MODE_NOT_ALLOWED: { message: '비교 모드는 로그인한 뒤 이용할 수 있습니다.', retry: 'login' },
}

/** Client-only codes whose message comes from where they are raised. */
const KEEP_MESSAGE: Record<string, RetryKind> = {
  IN_PROGRESS: 'none',
}

/** Guidance for a code; unknown codes keep the server message and allow a retry. */
export function errorGuide(code: string, fallbackMessage: string): ErrorGuide {
  const guide = GUIDES[code]
  if (guide !== undefined) return guide
  return { message: fallbackMessage, retry: KEEP_MESSAGE[code] ?? 'now' }
}
