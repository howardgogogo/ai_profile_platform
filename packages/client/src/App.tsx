import { Routes, Route, Navigate, useLocation } from 'react-router-dom'
import Layout from './components/Layout'
import Login from './pages/Login'
import Login1 from './pages/Login1'
import Dashboard from './pages/Dashboard'
import Agents from './pages/Agents'
import AgentDetail from './pages/AgentDetail'
import SkillStore from './pages/SkillStore'
import AIModels from './pages/AIModels'
import Sessions from './pages/Sessions'
import Chat from './pages/Chat'
import CronJobs from './pages/CronJobs'
import FileManager from './pages/FileManager'
import KnowledgeBase from './pages/KnowledgeBase'
import SystemSettings from './pages/SystemSettings'
import ApiAccess from './pages/ApiAccess'
import Nodes from './pages/Nodes'
import Plugins from './pages/Plugins'
import TerminalPage from './pages/Terminal'
import DesignSystem from './pages/DesignSystem'
import UserHistory from './pages/UserHistory'
import UserTasks from './pages/UserTasks'
import EmployeeList from './pages/EmployeeList'
import EmployeeForm from './pages/EmployeeForm'
import EmployeeSkills from './pages/EmployeeSkills'
import EmployeeKnowledge from './pages/EmployeeKnowledge'
import MCPServers from './pages/MCPServers'
import Profile from './pages/Profile'
import { isLoggedIn } from './lib/api'
import { ToastProvider } from './components/ToastProvider'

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
    </ToastProvider>
  )
}
