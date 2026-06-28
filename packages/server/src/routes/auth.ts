import Router from '@koa/router'
import * as ctrl from '../controllers/auth'

// Public routes (no auth required)
export const authPublicRoutes = new Router()
authPublicRoutes.get('/api/auth/status', ctrl.authStatus)
authPublicRoutes.post('/api/auth/register', ctrl.register)
authPublicRoutes.post('/api/auth/login', ctrl.login)
// SSO — AI Portal 单点登录（协议待定，已预留接入点）
authPublicRoutes.get('/api/auth/sso', ctrl.ssoBegin)
authPublicRoutes.get('/api/auth/sso/callback', ctrl.ssoCallback)
authPublicRoutes.post('/api/auth/sso', ctrl.ssoVerify)

// Protected routes (auth required)
export const authProtectedRoutes = new Router()
authProtectedRoutes.get('/api/auth/me', ctrl.getMe)
authProtectedRoutes.post('/api/auth/logout', ctrl.logout)
authProtectedRoutes.put('/api/auth/change-password', ctrl.changePassword)
authProtectedRoutes.put('/api/auth/profile', ctrl.updateProfile)
