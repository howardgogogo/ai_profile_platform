import Router from '@koa/router'
import * as ctrl from '../../controllers/hermes/models'

export const modelRoutes = new Router()

modelRoutes.get('/api/employee/available-models', ctrl.getAvailable)
modelRoutes.get('/api/employee/models', ctrl.getAvailable)
modelRoutes.get('/api/employee/models/config', ctrl.getConfigModels)
modelRoutes.put('/api/employee/models/config', ctrl.setConfigModel)
modelRoutes.get('/api/employee/models/options', ctrl.getModelOptions)

// Model context routes - temporarily disabled due to TS compilation issue
// modelRoutes.get('/api/employee/model-context', ctrl.getModelContext)
// modelRoutes.get('/api/employee/model-context/:provider/:model', ctrl.getModelContext)
// modelRoutes.put('/api/employee/model-context/:provider/:model', ctrl.updateModelContext)
// modelRoutes.put('/api/employee/model-context', ctrl.updateModelContext)
