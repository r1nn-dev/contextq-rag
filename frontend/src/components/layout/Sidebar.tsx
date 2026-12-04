import type { ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'
import { Icon } from '@/components/common/Icon'
import { Logo } from '@/components/common/Logo'
import { ThemeToggle } from '@/components/common/ThemeToggle'
import { useAuth } from '@/hooks/useAuth'
import { useGuestUsage } from '@/hooks/useGuestUsage'
import { requestNewChat } from '@/hooks/newChatGuard'

/** Guest footer (design.md §4.2): remaining questions in one line and the login button. */
export function GuestFooter(): JSX.Element {
  const { used, limit } = useGuestUsage()
  return (
    <div className="sidebar-footer guest-footer">
      <div className="guest-usage">
        <span>게스트 질문</span>
        <span className="guest-usage-count">
          {used}/{limit}
        </span>
      </div>
      <meter className="quota-bar" min={0} max={limit} value={used} aria-label={`게스트 질문 ${limit}회 중 ${used}회 사용`} />
      <Link to="/login" className="btn btn-primary btn-block">
        로그인
      </Link>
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
      <Link to="/account" className="email" title={`계정 정보 — ${user.email}`}>
        {user.email}
      </Link>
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
          <Logo />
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
          onClick={() => requestNewChat(() => navigate('/chat', { state: { fresh: Date.now() } }))}
        >
          <Icon name="plus" size={14} /> 새 대화
        </button>

        {status === 'guest' && (
          <p className="sidebar-hint">
            <Icon name="info" size={14} />
            <span>
              대화 이력을 저장하려면 <Link to="/login">로그인</Link>하세요.
            </span>
          </p>
        )}
        {status === 'user' && children}
      </div>
      {status === 'guest' ? <GuestFooter /> : <UserFooter />}
    </aside>
  )
}
