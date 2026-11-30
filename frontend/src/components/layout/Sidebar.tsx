import type { ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Icon } from '@/components/common/Icon'
import { Logo } from '@/components/common/Logo'
import { ThemeToggle } from '@/components/common/ThemeToggle'
import { useAuth } from '@/hooks/useAuth'
import { useGuestUsage } from '@/hooks/useGuestUsage'

export function GuestQuotaCard(): JSX.Element {
  const { used, limit } = useGuestUsage()
  return (
    <div className="guest-card">
      <div className="guest-card-title">게스트 모드</div>
      <div className="guest-card-count">
        질문 {limit}회 중 {used}회 사용
      </div>
      <meter className="quota-bar" min={0} max={limit} value={used} aria-hidden="true" />
    </div>
  )
}

export function UserFooter(): JSX.Element | null {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  if (user === null) return null
  const admin = user.role === 'ROLE_ADMIN'
  return (
    <div className="sidebar-footer">
      <span className={admin ? 'avatar avatar-admin' : 'avatar'}>{user.email.charAt(0).toUpperCase()}</span>
      <span className="email" title={user.email}>
        {user.email}
      </span>
      {admin && (
        <Link to="/admin/index" className="btn-ghost icon-btn" title="관리자 패널" aria-label="관리자 패널">
          <Icon name="grid" size={16} />
        </Link>
      )}
      <button
        type="button"
        className="btn-ghost icon-btn"
        title="로그아웃"
        aria-label="로그아웃"
        onClick={() => {
          void logout().then(() => navigate('/chat', { state: { fresh: Date.now() } }))
        }}
      >
        <Icon name="logout" size={16} />
      </button>
    </div>
  )
}

interface SidebarProps {
  children?: ReactNode
  /** true below 1100px, where the sidebar opens over the page */
  overlay?: boolean
  onFold?: () => void
}

/** Sidebar with the new-chat button, guest usage or the recent conversation list. */
export function Sidebar({ children, overlay = false, onFold }: SidebarProps): JSX.Element {
  const navigate = useNavigate()
  const { status } = useAuth()

  return (
    <aside className={overlay ? 'sidebar overlay' : 'sidebar'}>
      <div className="sidebar-top">
        <Link to="/" className="sidebar-logo">
          <Logo subtitle="버전별 공식 문서 Q&A" />
        </Link>
        <ThemeToggle />
        {onFold !== undefined && (
          <button type="button" className="icon-btn" onClick={onFold} title="사이드바 접기" aria-label="사이드바 접기">
            <Icon name={overlay ? 'close' : 'sidebar'} size={16} />
          </button>
        )}
      </div>
      <div className="sidebar-body">
        <button
          type="button"
          className="btn btn-primary sidebar-new-btn"
          onClick={() => navigate('/chat', { state: { fresh: Date.now() } })}
        >
          <Icon name="plus" size={14} /> 새 대화
        </button>

        {status === 'guest' && (
          <>
            <div className="sidebar-section-label">게스트 세션</div>
            <GuestQuotaCard />
            <p className="sidebar-note">로그인하면 하루 100회까지 질문하고, 대화 이력과 비교 모드를 쓸 수 있습니다.</p>
            <div className="sidebar-note">
              <Link to="/login" className="btn btn-primary btn-sm btn-block">
                로그인 / 회원가입
              </Link>
            </div>
          </>
        )}
        {status === 'user' && children}
      </div>
      <UserFooter />
    </aside>
  )
}
