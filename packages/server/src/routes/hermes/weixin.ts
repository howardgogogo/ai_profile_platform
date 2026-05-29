import Router from '@koa/router'
import * as ctrl from '../../controllers/hermes/weixin'

export const weixinRoutes = new Router()

weixinRoutes.get('/api/employee/weixin/qrcode', ctrl.getQrcode)
weixinRoutes.get('/api/employee/weixin/qrcode/status', ctrl.pollStatus)
weixinRoutes.post('/api/employee/weixin/save', ctrl.save)
