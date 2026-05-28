let gatewayManager: any = null

export function getGatewayManagerInstance(): any {
  return gatewayManager
}

export async function initGatewayManager(): Promise<void> {
  const { GatewayManager } = await import('./hermes/gateway-manager')
  const { getActiveProfileName } = await import('./hermes/hermes-profile')
  const activeProfile = getActiveProfileName()
  gatewayManager = new GatewayManager(activeProfile)

  await gatewayManager.detectAllOnStartup()
  if (process.env.HERMES_GATEWAY_AUTOSTART !== '0') {
    await gatewayManager.startAll()
    console.log("startall")
  } else {
    console.log('[bootstrap] gateway autostart disabled')
  }
}
