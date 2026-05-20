import { getGatewayManagerInstance } from '../../services/gateway-bootstrap'

function getGatewayManager() { return getGatewayManagerInstance() }

/** Resolve profile name from request */
function resolveProfile(ctx: any): string {
  const requestedProfile = ctx.get('x-hermes-profile') || (ctx.query.profile as string)
  if (requestedProfile) return requestedProfile

  try {
    const { getActiveProfileName } = require('../../services/hermes/hermes-profile')
    return getActiveProfileName()
  } catch {
    return 'monica'
  }
}

interface DingTalkPayload {
  msgtype: string
  text?: { content: string }
  conversationId?: string
  chatbotCorpId?: string
  chatbotUserId?: string
  msgId?: string
  senderNick?: string
  isAdmin?: boolean
  senderStaffId?: string
  sessionWebhookExpiredTime?: number
  createAt?: number
  senderCorpId?: string
  conversationType?: string
  senderId?: string
  sessionWebhook?: string
  robotCode?: string
  [key: string]: any
}

export async function handleDingTalkWebhook(ctx: any) {
  const payload = ctx.request.body as DingTalkPayload

  if (!payload || !payload.msgtype) {
    ctx.status = 400
    ctx.body = { error: 'Missing msgtype field' }
    return
  }

  // Build the message content for Hermes
  let message = ''
  if (payload.text?.content) {
    message = payload.text.content
  } else if (payload.content) {
    message = payload.content
  }

  // Get profile
  const profile = resolveProfile(ctx)

  // Get upstream (Hermes gateway)
  const mgr = getGatewayManager()
  let upstream = 'http://127.0.0.1:8846'
  if (mgr) {
    upstream = mgr.getUpstream(profile) || upstream
  }
  upstream = upstream.replace(/\/$/, '')

  // Forward to Hermes DingTalk webhook
  const url = `${upstream}/dingtalk/webhook`
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  }
  const mgr2 = getGatewayManager()
  if (mgr2) {
    const apiKey = mgr2.getApiKey(profile)
    if (apiKey) {
      headers['authorization'] = `Bearer ${apiKey}`
    }
  }

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    })

    const text = await res.text()
    ctx.status = res.status
    ctx.body = text
  } catch (err: any) {
    ctx.status = 502
    ctx.body = { error: `Failed to forward webhook: ${err.message}` }
  }
}