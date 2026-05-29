import Router from '@koa/router'
import * as ctrl from '../../controllers/hermes/providers'

export const providerRoutes = new Router()

providerRoutes.post('/api/employee/config/providers', ctrl.create)
providerRoutes.put('/api/employee/config/providers/:poolKey', ctrl.update)
providerRoutes.delete('/api/employee/config/providers/:poolKey', ctrl.remove)
