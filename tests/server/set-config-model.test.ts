import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import YAML from 'js-yaml'

let homeDir = ''

function hermesPath(...parts: string[]) {
  return join(homeDir, '.hermes', ...parts)
}

function writeGlobalConfig(content: string) {
  mkdirSync(hermesPath(), { recursive: true })
  writeFileSync(hermesPath('config.yaml'), content)
}

function readGlobalConfig(): Record<string, any> {
  try {
    return (YAML.load(readFileSync(hermesPath('config.yaml'), 'utf-8')) as Record<string, any>) || {}
  } catch {
    return {}
  }
}

async function loadController() {
  vi.resetModules()
  process.env.HERMES_HOME = hermesPath()
  vi.doMock('os', async () => ({
    ...(await vi.importActual<typeof import('os')>('os')),
    homedir: () => homeDir,
  }))
  vi.doMock('../../packages/server/src/db/index', async () => {
    const actual = await vi.importActual<typeof import('../../packages/server/src/db/index')>('../../packages/server/src/db/index')
    return {
      ...actual,
      getDb: () => null,
    }
  })
  return import('../../packages/server/src/controllers/hermes/models')
}

function makeCtx(body: any) {
  return { request: { body }, body: undefined as any, status: 200, set bodySetter(value: any) {} }
}

describe('setConfigModel', () => {
  beforeEach(() => {
    homeDir = mkdtempSync(join(tmpdir(), 'hwui-set-config-model-'))
  })

  afterEach(() => {
    vi.doUnmock('os')
    delete process.env.HERMES_HOME
    if (homeDir) rmSync(homeDir, { recursive: true, force: true })
    homeDir = ''
  })

  it('removes the only remaining custom provider when the client deletes it', async () => {
    writeGlobalConfig(
      `model:\n  default: minimax-m2\n  provider: custom:minimax-cn\n\ncustom_providers:\n  - name: minimax-cn\n    base_url: https://example.com/v1\n    model: minimax-m2\n`,
    )

    const { setConfigModel } = await loadController()
    const ctx = makeCtx({ providers: {} })
    await setConfigModel(ctx)

    const config = readGlobalConfig()
    expect(config.custom_providers).toEqual([])
  })

  it('removes a nested-prefix custom provider when deleted', async () => {
    // YAML can end up with a "custom:custom:..." name from an earlier client
    // save that did not strip the prefix. The delete path must still remove it.
    writeGlobalConfig(
      `model:\n  default: minimax-m2\n  provider: custom:custom:minimax-cn\n\ncustom_providers:\n  - name: "custom:minimax-cn"\n    base_url: https://example.com/v1\n    model: minimax-m2\n`,
    )

    const { setConfigModel } = await loadController()
    const ctx = makeCtx({ providers: {} })
    await setConfigModel(ctx)

    const config = readGlobalConfig()
    expect(config.custom_providers).toEqual([])
  })

  it('keeps other custom providers when one is deleted', async () => {
    writeGlobalConfig(
      `model:\n  default: minimax-m2\n  provider: custom:minimax-cn\n\ncustom_providers:\n  - name: minimax-cn\n    base_url: https://example.com/v1\n    model: minimax-m2\n  - name: deepseek\n    base_url: https://api.deepseek.com/v1\n    model: deepseek-chat\n`,
    )

    const { setConfigModel } = await loadController()
    const ctx = makeCtx({ providers: { 'custom:deepseek': { baseUrl: 'https://api.deepseek.com/v1', apiKey: 'sk', models: [{ id: 'deepseek-chat', name: 'deepseek-chat' }] } } })
    await setConfigModel(ctx)

    const config = readGlobalConfig()
    expect(config.custom_providers).toHaveLength(1)
    expect(config.custom_providers[0].name).toBe('deepseek')
  })
})
</content>
</invoke>