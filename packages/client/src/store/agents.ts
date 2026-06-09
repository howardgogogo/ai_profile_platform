import * as api from '../lib/api'

export async function fetchAgents() {
  const result = await api.listEmployees()
  return result.employees || []
}

export async function fetchAgentDetail(agentId: string) {
  // For AI employees, we don't have a file browsing API yet
  // Return a placeholder structure
  return {
    agentId,
    workspace: `workspace-${agentId}`,
    files: [],
  }
}

export async function createNewAgent(name: string, workspace?: string) {
  return api.createEmployee({
    id: name.toLowerCase().replace(/\s+/g, '_'),
    name,
    role: '助理',
    bio: workspace || '',
  })
}

export async function updateExistingAgent(agentId: string, updates: {
  name?: string; workspace?: string; model?: string; avatar?: string;
}) {
  return api.updateEmployee(agentId, {
    name: updates.name,
    avatar: updates.avatar,
  })
}

export async function removeAgent(agentId: string) {
  return api.deleteEmployee(agentId)
}

export async function fetchDashboardStats() {
  const [employeesResult, sessions, skills] = await Promise.all([
    api.listEmployees(),
    api.listSessions().catch(() => []),
    api.listSkills().catch(() => []),
  ])
  return {
    totalAgents: employeesResult.employees?.length || 0,
    totalSessions: sessions.length,
    totalSkills: skills.length,
  }
}
