import Router from '@koa/router'
import * as ctrl from '../../controllers/hermes/nous-auth'

export const nousAuthRoutes = new Router()

nousAuthRoutes.post('/api/employee/auth/nous/start', ctrl.start)
nousAuthRoutes.get('/api/employee/auth/nous/poll/:sessionId', ctrl.poll)
nousAuthRoutes.get('/api/employee/auth/nous/status', ctrl.status)
