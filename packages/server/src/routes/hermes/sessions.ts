import Router from '@koa/router'
import * as ctrl from '../../controllers/hermes/sessions'

export const sessionRoutes = new Router()

sessionRoutes.get('/api/employee/sessions/conversations', ctrl.listConversations)
sessionRoutes.get('/api/employee/sessions/conversations/:id/messages', ctrl.getConversationMessages)
sessionRoutes.get('/api/employee/sessions/conversations/:id/messages/paginated', ctrl.getConversationMessagesPaginated)
sessionRoutes.get('/api/employee/sessions', ctrl.list)
sessionRoutes.get('/api/employee/sessions/hermes', ctrl.listHermesSessions)
sessionRoutes.get('/api/employee/sessions/hermes/:id', ctrl.getHermesSession)
sessionRoutes.get('/api/employee/search/sessions', ctrl.search)
sessionRoutes.get('/api/employee/sessions/search', ctrl.search)
sessionRoutes.get('/api/employee/sessions/usage', ctrl.usageBatch)
sessionRoutes.get('/api/employee/usage/stats', ctrl.usageStats)
sessionRoutes.get('/api/employee/sessions/context-length', ctrl.contextLength)
sessionRoutes.get('/api/employee/sessions/:id', ctrl.get)
sessionRoutes.get('/api/employee/sessions/:id/export', ctrl.exportSession)
sessionRoutes.get('/api/employee/sessions/:id/usage', ctrl.usageSingle)
sessionRoutes.delete('/api/employee/sessions/:id', ctrl.remove)
sessionRoutes.post('/api/employee/sessions/batch-delete', ctrl.batchRemove)
sessionRoutes.post('/api/employee/sessions/:id/rename', ctrl.rename)
sessionRoutes.post('/api/employee/sessions/:id/workspace', ctrl.setWorkspace)
sessionRoutes.get('/api/employee/workspace/folders', ctrl.listWorkspaceFolders)
