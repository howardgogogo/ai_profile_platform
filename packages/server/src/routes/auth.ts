import Router from '@koa/router'
import * as ctrl from '../controllers/auth'

// Public routes (no auth required)
export const authPublicRoutes = new Router()
authPublicRoutes.get('/api/auth/status', ctrl.authStatus)
authPublicRoutes.post('/api/auth/register', ctrl.register)
authPublicRoutes.post('/api/auth/login', ctrl.login)

// Protected routes (auth required)
export const authProtectedRoutes = new Router()
authProtectedRoutes.get('/api/auth/me', ctrl.getMe)
authProtectedRoutes.post('/api/auth/logout', ctrl.logout)
authProtectedRoutes.put('/api/auth/change-password', ctrl.changePassword)
