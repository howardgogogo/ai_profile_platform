import Router from '@koa/router'
import * as ctrl from '../../controllers/hermes/gateways'

export const gatewayRoutes = new Router()

gatewayRoutes.get('/api/employee/gateways', ctrl.list)
gatewayRoutes.post('/api/employee/gateways/:name/start', ctrl.start)
gatewayRoutes.post('/api/employee/gateways/:name/stop', ctrl.stop)
gatewayRoutes.get('/api/employee/gateways/:name/health', ctrl.health)
