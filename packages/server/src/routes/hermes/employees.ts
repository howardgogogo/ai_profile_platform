import Router from '@koa/router'
import * as ctrl from '../../controllers/hermes/employees'
import * as configCtrl from '../../controllers/hermes/config'

export const employeeRoutes = new Router()

// Config routes (must be before :name routes to avoid "config" being matched as a name)
employeeRoutes.get('/api/employee/config', configCtrl.getConfig)
employeeRoutes.put('/api/employee/config', configCtrl.updateConfig)
employeeRoutes.put('/api/employee/config/credentials', configCtrl.updateCredentials)

// List all employees
employeeRoutes.get('/api/employee/employees', ctrl.list)

// Get single employee
employeeRoutes.get('/api/employee/employees/:name', ctrl.get)

// Update employee metadata
employeeRoutes.put('/api/employee/employees/:name', ctrl.update)

// Delete employee metadata
employeeRoutes.delete('/api/employee/employees/:name', ctrl.remove)

// Upload avatar
employeeRoutes.post('/api/employee/employees/:name/avatar', ctrl.uploadAvatar)

// Get avatar
employeeRoutes.get('/api/employee/employees/:name/avatar', ctrl.getAvatar)

// Add MCP service
employeeRoutes.post('/api/employee/employees/:name/mcp', ctrl.addMcpService)

// Remove MCP service
employeeRoutes.delete('/api/employee/employees/:name/mcp/:serviceName', ctrl.removeMcpService)

// Upload file to employee workspace
employeeRoutes.post('/api/employee/employees/:name/filemanager/upload', ctrl.uploadFile)

// Delete file from employee workspace
employeeRoutes.delete('/api/employee/employees/:name/filemanager/delete', ctrl.deleteFile)
