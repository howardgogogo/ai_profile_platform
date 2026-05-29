import Router from '@koa/router'
import * as ctrl from '../../controllers/hermes/jobs'

export const jobRoutes = new Router()

jobRoutes.get('/api/employee/jobs', ctrl.list)
jobRoutes.get('/api/employee/jobs/:id', ctrl.get)
jobRoutes.post('/api/employee/jobs', ctrl.create)
jobRoutes.patch('/api/employee/jobs/:id', ctrl.update)
jobRoutes.delete('/api/employee/jobs/:id', ctrl.remove)
jobRoutes.post('/api/employee/jobs/:id/pause', ctrl.pause)
jobRoutes.post('/api/employee/jobs/:id/resume', ctrl.resume)
jobRoutes.post('/api/employee/jobs/:id/run', ctrl.run)

// Cron aliases (frontend uses /api/employee/cron/jobs)
jobRoutes.get('/api/employee/cron/jobs', ctrl.list)
jobRoutes.get('/api/employee/cron/jobs/:id', ctrl.get)
jobRoutes.post('/api/employee/cron/jobs', ctrl.create)
jobRoutes.delete('/api/employee/cron/jobs/:id', ctrl.remove)
jobRoutes.put('/api/employee/cron/jobs/:id/toggle', ctrl.toggle)
jobRoutes.post('/api/employee/cron/jobs/:id/run', ctrl.run)
jobRoutes.patch('/api/employee/cron/jobs/:id', ctrl.update)
