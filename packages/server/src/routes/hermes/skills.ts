import Router from '@koa/router'
import * as ctrl from '../../controllers/hermes/skills'

export const skillRoutes = new Router()

// Proxy to upstream and transform enabled→disabled
skillRoutes.get('/api/hermes/skills', ctrl.list)
skillRoutes.put('/api/hermes/skills/toggle', ctrl.toggle)

// Download (local zip), files listing, and file reading are handled locally
skillRoutes.get('/api/hermes/skills/:name/download', ctrl.download)
skillRoutes.get('/api/hermes/skills/:category/:skill/files', ctrl.listFiles)
skillRoutes.get('/api/hermes/skills/{*path}', ctrl.readFile_)
skillRoutes.post('/api/hermes/skills/upload', ctrl.uploadSkill)
