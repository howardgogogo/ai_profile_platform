import Router from '@koa/router'
import * as ctrl from '../../controllers/hermes/models'

export const modelRoutes = new Router()

modelRoutes.get('/api/hermes/available-models', ctrl.getAvailable)
modelRoutes.get('/api/hermes/models', ctrl.getAvailable)
modelRoutes.get('/api/hermes/models/config', ctrl.getConfigModels)
modelRoutes.put('/api/hermes/models/config', ctrl.setConfigModel)

// Model context routes - temporarily disabled due to TS compilation issue
// modelRoutes.get('/api/hermes/model-context', ctrl.getModelContext)
// modelRoutes.get('/api/hermes/model-context/:provider/:model', ctrl.getModelContext)
// modelRoutes.put('/api/hermes/model-context/:provider/:model', ctrl.updateModelContext)
// modelRoutes.put('/api/hermes/model-context', ctrl.updateModelContext)
