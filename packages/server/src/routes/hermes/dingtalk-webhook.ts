import Router from '@koa/router'
import { handleDingTalkWebhook } from '../../controllers/hermes/dingtalk-webhook'

export const dingtalkRoutes = new Router()

// DingTalk webhook proxy route
dingtalkRoutes.post('/dingtalk/webhook', handleDingTalkWebhook)