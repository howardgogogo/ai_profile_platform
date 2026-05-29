import Router from '@koa/router'
import * as ctrl from '../../controllers/hermes/profiles'

export const profileRoutes = new Router()

profileRoutes.get('/api/employee/profiles', ctrl.list)
profileRoutes.post('/api/employee/profiles', ctrl.create)
profileRoutes.get('/api/employee/profiles/:name', ctrl.get)
profileRoutes.delete('/api/employee/profiles/:name', ctrl.remove)
profileRoutes.post('/api/employee/profiles/:name/rename', ctrl.rename)
profileRoutes.put('/api/employee/profiles/active', ctrl.switchProfile)
profileRoutes.post('/api/employee/profiles/:name/export', ctrl.exportProfile)
profileRoutes.post('/api/employee/profiles/import', ctrl.importProfile)
