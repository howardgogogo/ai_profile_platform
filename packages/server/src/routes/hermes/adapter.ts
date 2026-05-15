import Router from '@koa/router'

export const mcpRoutes = new Router()

// List all MCP servers
mcpRoutes.get('/api/mcp/servers', ctx => {
  ctx.body = { servers: [] }
})

// Get MCP servers bound to an employee
mcpRoutes.get('/api/mcp/employees/:employeeId/servers', ctx => {
  ctx.body = { servers: [] }
})

// Get MCP bindings for an employee
mcpRoutes.get('/api/mcp/employees/:employeeId/bindings', ctx => {
  ctx.body = { bindings: [] }
})

// Bind an employee to an MCP server
mcpRoutes.post('/api/mcp/employees/:employeeId/bindings', ctx => {
  ctx.status = 400
  ctx.body = { error: 'MCP binding not implemented in Hermes adapter' }
})

// Unbind an employee from an MCP server
mcpRoutes.delete('/api/mcp/employees/:employeeId/bindings/:bindingId', ctx => {
  ctx.status = 400
  ctx.body = { error: 'MCP binding not implemented in Hermes adapter' }
})

// Employee skills (legacy path - proxied to Hermes via catch-all, but Hermes doesn't have it)
mcpRoutes.get('/api/employees/:employeeId/skills', ctx => {
  ctx.body = { skills: [] }
})

mcpRoutes.post('/api/employees/:employeeId/skills', ctx => {
  ctx.status = 400
  ctx.body = { error: 'Employee skills not implemented in Hermes adapter' }
})

mcpRoutes.delete('/api/employees/:employeeId/skills/:skillName', ctx => {
  ctx.status = 400
  ctx.body = { error: 'Employee skills not implemented in Hermes adapter' }
})

// Employee channel definitions
mcpRoutes.get('/api/employees/:employeeId/channels/definitions', ctx => {
  ctx.body = { channels: {} }
})

// Employee channels
mcpRoutes.get('/api/employees/:employeeId/channels', ctx => {
  ctx.body = { channels: [] }
})

mcpRoutes.get('/api/employees/:employeeId/channels/:channelType/config', ctx => {
  ctx.body = { config: null }
})

mcpRoutes.post('/api/employees/:employeeId/channels/:channelType', ctx => {
  ctx.status = 400
  ctx.body = { error: 'Employee channel config not implemented in Hermes adapter' }
})

mcpRoutes.delete('/api/employees/:employeeId/channels/:channelType', ctx => {
  ctx.status = 400
  ctx.body = { error: 'Employee channel config not implemented in Hermes adapter' }
})

// Employee sessions
mcpRoutes.get('/api/employees/:employeeId/sessions', ctx => {
  ctx.body = { sessions: [] }
})

mcpRoutes.post('/api/employees/:employeeId/sessions', ctx => {
  ctx.status = 400
  ctx.body = { error: 'Employee sessions not implemented in Hermes adapter' }
})

mcpRoutes.get('/api/employees/:employeeId/sessions/:sessionKey', ctx => {
  ctx.status = 404
  ctx.body = { error: 'Session not found' }
})

mcpRoutes.put('/api/employees/:employeeId/sessions/:sessionKey', ctx => {
  ctx.status = 400
  ctx.body = { error: 'Employee sessions not implemented in Hermes adapter' }
})

mcpRoutes.post('/api/employees/:employeeId/sessions/:sessionKey/archive', ctx => {
  ctx.status = 400
  ctx.body = { error: 'Employee sessions not implemented in Hermes adapter' }
})

mcpRoutes.delete('/api/employees/:employeeId/sessions/:sessionKey', ctx => {
  ctx.status = 400
  ctx.body = { error: 'Employee sessions not implemented in Hermes adapter' }
})

// Employee memories
mcpRoutes.get('/api/employees/:employeeId/memories', ctx => {
  ctx.body = { memories: [] }
})

mcpRoutes.post('/api/employees/:employeeId/memories', ctx => {
  ctx.status = 400
  ctx.body = { error: 'Employee memories not implemented in Hermes adapter' }
})

mcpRoutes.get('/api/employees/:employeeId/memories/:memoryId', ctx => {
  ctx.status = 404
  ctx.body = { error: 'Memory not found' }
})

mcpRoutes.delete('/api/employees/:employeeId/memories/:memoryId', ctx => {
  ctx.status = 400
  ctx.body = { error: 'Employee memories not implemented in Hermes adapter' }
})

mcpRoutes.get('/api/employees/:employeeId/memories/search', ctx => {
  ctx.body = { memories: [] }
})

// Employee model config
mcpRoutes.get('/api/employees/:employeeId/model', ctx => {
  ctx.body = { employee_id: ctx.params.employeeId, provider_name: null, model_id: null, token_budget: null }
})

mcpRoutes.put('/api/employees/:employeeId/model', ctx => {
  ctx.status = 400
  ctx.body = { error: 'Employee model config not implemented in Hermes adapter' }
})

mcpRoutes.delete('/api/employees/:employeeId/model', ctx => {
  ctx.status = 400
  ctx.body = { error: 'Employee model config not implemented in Hermes adapter' }
})

// Employee container info
mcpRoutes.get('/api/hermes/employees/:name/container/info', ctx => {
  ctx.body = { container_name: null, status: 'none', docker_id: null, created_at: null }
})

mcpRoutes.post('/api/admin/employees/:employeeId/container/start', ctx => {
  ctx.body = { ok: false, error: 'Containers not available in Hermes' }
})

mcpRoutes.post('/api/admin/employees/:employeeId/container/pause', ctx => {
  ctx.body = { ok: false, error: 'Containers not available in Hermes' }
})

mcpRoutes.delete('/api/admin/employees/:employeeId/container', ctx => {
  ctx.body = { ok: false, error: 'Containers not available in Hermes' }
})

// Knowledge files for a profile
mcpRoutes.get('/api/hermes/profiles/:name/knowledge', ctx => {
  ctx.body = { files: [] }
})

// Models list (separate from models/config)
mcpRoutes.get('/api/hermes/models', ctx => {
  ctx.body = { models: [] }
})

// Models config at correct path (frontend uses /api/hermes/models/config, backend has /api/hermes/config/models)
mcpRoutes.get('/api/hermes/models/config', ctx => {
  ctx.body = { models: [], providers: {}, default_model: '' }
})

mcpRoutes.put('/api/hermes/models/config', ctx => {
  // Silently accept - Hermes backend doesn't persist this but shouldn't error
  ctx.body = { success: true }
})