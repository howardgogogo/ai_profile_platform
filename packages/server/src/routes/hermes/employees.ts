import Router from '@koa/router'
import * as ctrl from '../../controllers/hermes/employees'

export const employeeRoutes = new Router()

// List all employees
employeeRoutes.get('/api/hermes/employees', ctrl.list)

// Get single employee
employeeRoutes.get('/api/hermes/employees/:name', ctrl.get)

// Update employee metadata
employeeRoutes.put('/api/hermes/employees/:name', ctrl.update)

// Delete employee metadata
employeeRoutes.delete('/api/hermes/employees/:name', ctrl.remove)

// Upload avatar
employeeRoutes.post('/api/hermes/employees/:name/avatar', ctrl.uploadAvatar)

// Get avatar
employeeRoutes.get('/api/hermes/employees/:name/avatar', ctrl.getAvatar)

// Add MCP service
employeeRoutes.post('/api/hermes/employees/:name/mcp', ctrl.addMcpService)

// Remove MCP service
employeeRoutes.delete('/api/hermes/employees/:name/mcp/:serviceName', ctrl.removeMcpService)
