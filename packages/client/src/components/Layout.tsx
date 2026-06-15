import { useEffect, useState } from 'react'
import { Outlet, useLocation, useSearchParams } from 'react-router-dom'
import { Menu, X } from 'lucide-react'
import Sidebar from './Sidebar'
import Brand from './Brand'
import { NotificationProvider } from './NotificationProvider'

export default function Layout() {
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const [drawerOpen, setDrawerOpen] = useState(false)
  // Collapse sidebar only on /chat without session parameter
  const isEmptyChatPage = location.pathname === '/chat' && !searchParams.get('session')

  useEffect(() => {
    setDrawerOpen(false)
  }, [location.pathname, location.search])

  return (
    <NotificationProvider>
      <div className="flex h-screen overflow-hidden bg-bg-primary relative">
        {/* Subtle Background Orbs - 柔和橙色光晕 */}
        <div className="fixed inset-0 pointer-events-none -z-10 overflow-hidden">
          <div className="absolute top-[-10%] right-[-5%] w-[800px] h-[800px] bg-gradient-to-bl from-primary/8 via-transparent to-transparent rounded-full blur-3xl" />
          <div className="absolute bottom-[-10%] left-[-5%] w-[700px] h-[700px] bg-gradient-to-tr from-primary/6 via-transparent to-transparent rounded-full blur-3xl" />
          <div className="absolute top-[40%] left-[50%] w-[500px] h-[500px] bg-gradient-to-r from-primary/5 to-transparent rounded-full blur-3xl -translate-x-1/2 -translate-y-1/2" />
        </div>

        <div className="hidden md:block lg:hidden">
          <Sidebar collapsed />
        </div>
        <div className="hidden lg:block">
          <Sidebar collapsed={isEmptyChatPage} />
        </div>

        {drawerOpen && (
          <div className="fixed inset-0 z-50 md:hidden">
            <button
              type="button"
              aria-label="关闭导航"
              onClick={() => setDrawerOpen(false)}
              className="absolute inset-0 bg-bg-primary/60 backdrop-blur-sm"
            />
            <div className="relative z-10 h-full w-fit">
              <Sidebar variant="drawer" onNavigate={() => setDrawerOpen(false)} />
            </div>
          </div>
        )}

        {/* Main Content */}
        <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
          <header className="md:hidden flex h-14 shrink-0 items-center justify-between border-b border-border-subtle bg-bg-primary/80 px-4 backdrop-blur-xl">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="flex h-10 w-10 items-center justify-center rounded-xl bg-bg-secondary border border-border-subtle text-text-secondary"
              aria-label="打开导航"
            >
              <Menu size={18} />
            </button>
            <Brand gradient="sunset" />
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="flex h-10 w-10 items-center justify-center rounded-xl text-transparent pointer-events-none"
              aria-hidden="true"
            >
              <X size={18} />
            </button>
          </header>
          <main className="flex-1 min-w-0 overflow-y-auto">
            <Outlet />
          </main>
        </div>
      </div>
    </NotificationProvider>
  )
}
