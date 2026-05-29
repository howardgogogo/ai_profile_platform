import Router from '@koa/router'
import * as ctrl from '../../controllers/hermes/memory'

export const memoryRoutes = new Router()

memoryRoutes.get('/api/employee/memory', ctrl.get)
memoryRoutes.post('/api/employee/memory', ctrl.save)
