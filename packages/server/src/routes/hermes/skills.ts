import Router from '@koa/router'
import * as ctrl from '../../controllers/hermes/skills'

export const skillRoutes = new Router()

// Proxy to upstream and transform enabled→disabled
skillRoutes.get('/api/employee/skills', ctrl.list)
skillRoutes.put('/api/employee/skills/toggle', ctrl.toggle)

// Download (local zip), files listing, and file reading are handled locally
skillRoutes.get('/api/employee/skills/:name/download', ctrl.download)
skillRoutes.get('/api/employee/skills/:category/:skill/files', ctrl.listFiles)
skillRoutes.get('/api/employee/skills/{*path}', ctrl.readFile_)
skillRoutes.post('/api/employee/skills/upload', ctrl.uploadSkill)

// Employee-specific available skills (filtered by that employee's profile config.yaml skills.disabled)
skillRoutes.get('/api/employees/:employeeId/available-skills', ctrl.listAvailable)
