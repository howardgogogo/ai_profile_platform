import { Outlet, useLocation, useSearchParams } from 'react-router-dom'
import Sidebar from './Sidebar'
import { NotificationProvider } from './NotificationProvider'

export default function Layout() {
  const location = useLocation()
  const [searchParams] = useSearchParams()
  // Collapse sidebar only on /chat without session parameter
  const isEmptyChatPage = location.pathname === '/chat' && !searchParams.get('session')

  return (
    <NotificationProvider>
      <div className="flex h-screen overflow-hidden bg-bg-primary relative">
        {/* Subtle Background Orbs - 柔和橙色光晕 */}
        <div className="fixed inset-0 pointer-events-none -z-10 overflow-hidden">
          <div className="absolute top-[-10%] right-[-5%] w-[800px] h-[800px] bg-gradient-to-bl from-primary/8 via-transparent to-transparent rounded-full blur-3xl" />
          <div className="absolute bottom-[-10%] left-[-5%] w-[700px] h-[700px] bg-gradient-to-tr from-primary/6 via-transparent to-transparent rounded-full blur-3xl" />
          <div className="absolute top-[40%] left-[50%] w-[500px] h-[500px] bg-gradient-to-r from-primary/5 to-transparent rounded-full blur-3xl -translate-x-1/2 -translate-y-1/2" />
        </div>

        {/* Sidebar */}
        <Sidebar collapsed={isEmptyChatPage} />

        {/* Main Content */}
        <div className="flex-1 flex flex-col overflow-hidden">
          <main className="flex-1 overflow-y-auto">
            <Outlet />
          </main>
        </div>
      </div>
    </NotificationProvider>
  )
}
