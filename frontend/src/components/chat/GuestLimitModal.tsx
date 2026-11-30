// Guest limit modal (docs/ui/screenshots/11, policy §9.2 GUEST_QUOTA_EXCEEDED → 로그인 유도 모달).

import { useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from '@/components/common/Icon'
import '@/styles/auth.css'

const COPY: Record<string, { title: string; body: string }> = {
  GUEST_QUOTA_EXCEEDED: { title: '게스트 질문을 모두 사용했습니다', body: '게스트는 5회까지 질문할 수 있습니다.' },
  GUEST_SESSION_LIMIT: {
    title: '게스트 이용이 잠시 제한되었습니다',
    body: '같은 네트워크에서 게스트 세션이 너무 많이 만들어졌습니다.',
  },
  // opened from the locked compare toggle (api-spec 0.6: guests cannot use compare mode)
  GUEST_MODE_NOT_ALLOWED: {
    title: '비교 모드는 로그인한 뒤 쓸 수 있습니다',
    body: '같은 질문을 두 버전 문서에 함께 묻고 달라진 점을 표로 정리합니다.',
  },
}

interface GuestLimitModalProps {
  code: string
  onClose: () => void
}

export function GuestLimitModal({ code, onClose }: GuestLimitModalProps): JSX.Element {
  const primaryRef = useRef<HTMLAnchorElement>(null)
  useEffect(() => {
    primaryRef.current?.focus()
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const kind = code === 'GUEST_SESSION_LIMIT' || code === 'GUEST_MODE_NOT_ALLOWED' ? code : 'GUEST_QUOTA_EXCEEDED'
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="guest-limit-title"
        onClick={(e) => e.stopPropagation()}
      >
        <Icon name="lock" size={28} className="state-icon" />
        <h2 id="guest-limit-title">{COPY[kind].title}</h2>
        <p>
          {COPY[kind].body}
          <br />
          로그인하면 하루 100회까지 질문할 수 있습니다.
        </p>
        <Link ref={primaryRef} to="/signup" className="btn btn-primary btn-block">
          회원가입으로 계속하기
        </Link>
        <Link to="/login" className="btn btn-outline btn-block">
          로그인
        </Link>
        <p className="faint">가입하면 대화 이력 저장과 비교 모드도 쓸 수 있습니다.</p>
      </div>
    </div>
  )
}
