import Router from '@koa/router'
import * as ctrl from '../../controllers/hermes/codex-auth'

export const codexAuthRoutes = new Router()

codexAuthRoutes.post('/api/employee/auth/codex/start', ctrl.start)
codexAuthRoutes.get('/api/employee/auth/codex/poll/:sessionId', ctrl.poll)
codexAuthRoutes.get('/api/employee/auth/codex/status', ctrl.status)
