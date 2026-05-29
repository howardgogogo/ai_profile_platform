import Router from '@koa/router'
import * as ctrl from '../../controllers/hermes/copilot-auth'

export const copilotAuthRoutes = new Router()

copilotAuthRoutes.post('/api/employee/auth/copilot/start', ctrl.start)
copilotAuthRoutes.get('/api/employee/auth/copilot/poll/:sessionId', ctrl.poll)
copilotAuthRoutes.get('/api/employee/auth/copilot/check-token', ctrl.checkToken)
copilotAuthRoutes.post('/api/employee/auth/copilot/enable', ctrl.enable)
copilotAuthRoutes.post('/api/employee/auth/copilot/disable', ctrl.disable)
