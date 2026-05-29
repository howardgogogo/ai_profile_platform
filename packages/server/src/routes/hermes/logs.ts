import Router from '@koa/router'
import * as ctrl from '../../controllers/hermes/logs'

export const logRoutes = new Router()

logRoutes.get('/api/employee/logs', ctrl.list)
logRoutes.get('/api/employee/logs/:name', ctrl.read)
