import { lazy, Suspense } from 'react'
import { Routes, Route, Navigate, useLocation } from 'react-router-dom'
import Layout from './components/Layout'
import Login from './pages/Login'
import { isLoggedIn } from './lib/api'
import { ToastProvider } from './components/ToastProvider'

// 路由级懒加载：首屏只编译当前路由对应的 chunk，避免 dev 下 25 个页面全量编译、
// prod 下全打进首包，显著缩短白屏时间。
const Login1 = lazy(() => import('./pages/Login1'))
const Dashboard = lazy(() => import('./pages/Dashboard'))
const Agents = lazy(() => import('./pages/Agents'))
const AgentDetail = lazy(() => import('./pages/AgentDetail'))
const SkillStore = lazy(() => import('./pages/SkillStore'))
const AIModels = lazy(() => import('./pages/AIModels'))
const Sessions = lazy(() => import('./pages/Sessions'))
const Chat = lazy(() => import('./pages/Chat'))
const CronJobs = lazy(() => import('./pages/CronJobs'))
const FileManager = lazy(() => import('./pages/FileManager'))
const KnowledgeBase = lazy(() => import('./pages/KnowledgeBase'))
const SystemSettings = lazy(() => import('./pages/SystemSettings'))
const ApiAccess = lazy(() => import('./pages/ApiAccess'))
const Nodes = lazy(() => import('./pages/Nodes'))
const Plugins = lazy(() => import('./pages/Plugins'))
const TerminalPage = lazy(() => import('./pages/Terminal'))
const DesignSystem = lazy(() => import('./pages/DesignSystem'))
const UserHistory = lazy(() => import('./pages/UserHistory'))
const UserTasks = lazy(() => import('./pages/UserTasks'))
const EmployeeList = lazy(() => import('./pages/EmployeeList'))
const EmployeeForm = lazy(() => import('./pages/EmployeeForm'))
const EmployeeSkills = lazy(() => import('./pages/EmployeeSkills'))
const EmployeeKnowledge = lazy(() => import('./pages/EmployeeKnowledge'))
const MCPServers = lazy(() => import('./pages/MCPServers'))
const Profile = lazy(() => import('./pages/Profile'))

function RequireAuth({ children }: { children: React.ReactNode }) {
  // Dev/debug escape hatch: when the build sets VITE_AUTH_DISABLED=1 the SPA
  // skips the login gate entirely (pair with the server's AUTH_DISABLED=1).
  if (import.meta.env.VITE_AUTH_DISABLED === '1' || import.meta.env.VITE_AUTH_DISABLED === 'true') {
    return <>{children}</>
  }
  if (!isLoggedIn()) return <Navigate to="/login" replace />
  return <>{children}</>
}

// Redirect component for /admin/employees/* routes
function AdminEmployeesRedirect() {
  const location = useLocation()

  // Extract the path after /admin/employees/
  const remainder = location.pathname.replace('/admin/employees/', '')

  if (remainder) {
    return <Navigate to={`/employees/${remainder}`} replace />
  }
  return <Navigate to="/employees" replace />
}

export default function App() {
  return (
    <ToastProvider>
    <Suspense fallback={<RouteFallback />}>
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/login1" element={<Login1 />} />
      <Route path="/" element={<RequireAuth><Layout /></RequireAuth>}>
        <Route index element={<Dashboard />} />
        <Route path="history" element={<UserHistory />} />
        <Route path="cron" element={<CronJobs />} />
        <Route path="employees" element={<EmployeeList />} />
        <Route path="employees/new" element={<EmployeeForm />} />
        <Route path="employees/:id" element={<EmployeeForm />} />
        <Route path="employees/:id/skills" element={<EmployeeSkills />} />
        <Route path="employees/:id/knowledge" element={<EmployeeKnowledge />} />
        <Route path="skills" element={<SkillStore />} />
        <Route path="files" element={<FileManager />} />
        <Route path="models" element={<AIModels />} />
        <Route path="settings" element={<SystemSettings />} />
        {/* Legacy routes */}
        <Route path="dashboard" element={<Navigate to="/" replace />} />
        <Route path="chat" element={<Chat />} />
        <Route path="agents" element={<Agents />} />
        <Route path="agents/:id" element={<AgentDetail />} />
        <Route path="sessions" element={<Sessions />} />
        <Route path="knowledge" element={<KnowledgeBase />} />
        <Route path="user/history" element={<Navigate to="/history" replace />} />
        <Route path="user/tasks" element={<UserTasks />} />
        <Route path="admin/employees/*" element={<AdminEmployeesRedirect />} />
        <Route path="nodes" element={<Nodes />} />
        <Route path="api" element={<ApiAccess />} />
        <Route path="plugins" element={<Plugins />} />
        <Route path="terminal" element={<TerminalPage />} />
        <Route path="design" element={<DesignSystem />} />
        <Route path="mcp" element={<MCPServers />} />
        <Route path="profile" element={<Profile />} />
      </Route>
    </Routes>
    </Suspense>
    </ToastProvider>
  )
}

// 路由 chunk 加载期间的占位：此时 Layout 已挂载，只是子页面还在编译/下载。
function RouteFallback() {
  return (
    <div className="flex h-full items-center justify-center text-text-secondary">
      <div className="flex gap-1.5">
        <span className="h-2 w-2 rounded-full bg-primary/50 animate-pulse" />
        <span className="h-2 w-2 rounded-full bg-primary/50 animate-pulse [animation-delay:120ms]" />
        <span className="h-2 w-2 rounded-full bg-primary/50 animate-pulse [animation-delay:240ms]" />
      </div>
    </div>
  )
}
