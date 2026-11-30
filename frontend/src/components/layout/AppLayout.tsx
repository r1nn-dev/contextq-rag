import { Outlet } from 'react-router-dom'
import { useAuth } from '@/hooks/useAuth'
import { RecentConversations } from './RecentConversations'
import { Sidebar } from './Sidebar'

export function AppLayout(): JSX.Element {
  const { status, warning } = useAuth()
  return (
    <div className="app-shell">
      <Sidebar>
        <RecentConversations />
      </Sidebar>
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
    </div>
  )
}
