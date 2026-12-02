import { useEffect, useState } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import { NewChatConfirm } from '@/components/chat/NewChatConfirm'
import { Icon } from '@/components/common/Icon'
import { useAuth } from '@/hooks/useAuth'
import { NARROW_QUERY, useMediaQuery } from '@/hooks/useMediaQuery'
import { requestNewChat } from '@/hooks/newChatGuard'
import { RecentConversations } from './RecentConversations'
import { Sidebar } from './Sidebar'

/**
 * Wide screens: the sidebar can be folded into a rail. Below 1100px it is folded by default
 * and opens over the page; moving to another page closes it. Nothing is stored.
 */
export function AppLayout(): JSX.Element {
  const { status, warning } = useAuth()
  const narrow = useMediaQuery(NARROW_QUERY)
  const navigate = useNavigate()
  const { pathname, state } = useLocation()
  const [folded, setFolded] = useState(false)
  const [overlayOpen, setOverlayOpen] = useState(false)

  useEffect(() => setOverlayOpen(false), [pathname, state, narrow])

  const open = narrow ? overlayOpen : !folded
  const close = (): void => (narrow ? setOverlayOpen(false) : setFolded(true))
  const expand = (): void => (narrow ? setOverlayOpen(true) : setFolded(false))

  return (
    <div className="app-shell">
      {open && narrow && <div className="drawer-backdrop" onClick={close} aria-hidden="true" />}
      {open ? (
        <Sidebar overlay={narrow} onFold={close}>
          <RecentConversations />
        </Sidebar>
      ) : (
        <nav className="sidebar-rail" aria-label="사이드바">
          <button type="button" className="icon-btn" onClick={expand} title="사이드바 열기" aria-label="사이드바 열기">
            <Icon name="menu" size={18} />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => requestNewChat(() => navigate('/chat', { state: { fresh: Date.now() } }))}
            title="새 대화"
            aria-label="새 대화"
          >
            <Icon name="plus" size={18} />
          </button>
        </nav>
      )}
      <main className="main">
        {warning !== null && (
          <div className="banner banner-error" role="status">
            {warning}
          </div>
        )}
        {status === 'checking' ? (
          <div className="center-fill">
            <span className="spinner" />
          </div>
        ) : (
          <Outlet />
        )}
      </main>
      <NewChatConfirm />
    </div>
  )
}
