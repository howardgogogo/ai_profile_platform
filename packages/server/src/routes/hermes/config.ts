import Router from '@koa/router'
import * as ctrl from '../../controllers/hermes/config'

export const configRoutes = new Router()

configRoutes.get('/api/employee/config', ctrl.getConfig)
configRoutes.put('/api/employee/config', ctrl.updateConfig)
configRoutes.put('/api/employee/config/credentials', ctrl.updateCredentials)
