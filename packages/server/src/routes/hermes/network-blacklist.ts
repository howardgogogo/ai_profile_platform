import Router from '@koa/router'
import { readFile, writeFile, copyFile } from 'fs/promises'
import YAML from 'js-yaml'
import { randomUUID } from 'crypto'
import { resolve, join } from 'path'
import { homedir } from 'os'

const HERMES_BASE = process.env.HERMES_HOME || resolve(homedir(), '.hermes')
const GLOBAL_CONFIG = join(HERMES_BASE, 'config.yaml')

async function readConfig(): Promise<Record<string, any>> {
  const raw = await readFile(GLOBAL_CONFIG, 'utf-8')
  return (YAML.load(raw) as Record<string, any>) || {}
}

async function writeConfig(data: Record<string, any>): Promise<void> {
  await copyFile(GLOBAL_CONFIG, GLOBAL_CONFIG + '.bak')
  const yamlStr = YAML.dump(data, {
    lineWidth: -1,
    noRefs: true,
    quotingType: '"',
    forceQuotes: true,
  })
  await writeFile(GLOBAL_CONFIG, yamlStr, 'utf-8')
}

const blacklistRoutes = new Router({ prefix: '/api/hermes' })

blacklistRoutes.get('/network-blacklist', async (ctx) => {
  try {
    const config = await readConfig()
    const blacklist = config.networkBlacklist || { enabled: false, policy: 'block', rules: [] }
    ctx.body = blacklist
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
})

blacklistRoutes.put('/network-blacklist', async (ctx) => {
  try {
    const { enabled, policy } = ctx.request.body as { enabled?: boolean; policy?: 'block' | 'log' }
    const config = await readConfig()
    if (!config.networkBlacklist) {
      config.networkBlacklist = { enabled: false, policy: 'block', rules: [] }
    }
    if (enabled !== undefined) config.networkBlacklist.enabled = enabled
    if (policy !== undefined) config.networkBlacklist.policy = policy
    await writeConfig(config)
    ctx.body = { success: true }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
})

blacklistRoutes.post('/network-blacklist/rules', async (ctx) => {
  try {
    const { name, type, content, description, status = 'enabled', createdBy = 'admin' } = ctx.request.body as {
      name: string
      type: 'domain' | 'url' | 'keyword' | 'ip' | 'filetype'
      content: string
      description?: string
      status?: 'enabled' | 'disabled'
      createdBy?: string
    }
    if (!name || !content) {
      ctx.status = 400
      ctx.body = { error: 'Missing name or content' }
      return
    }
    const config = await readConfig()
    if (!config.networkBlacklist) {
      config.networkBlacklist = { enabled: false, policy: 'block', rules: [] }
    }
    const rule = {
      id: randomUUID(),
      name,
      type,
      content,
      description: description || '',
      status,
      createdBy,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }
    config.networkBlacklist.rules.push(rule)
    await writeConfig(config)
    ctx.body = rule
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
})

blacklistRoutes.put('/network-blacklist/rules/:id', async (ctx) => {
  try {
    const { id } = ctx.params
    const { name, type, content, description, status } = ctx.request.body as {
      name?: string
      type?: 'domain' | 'url' | 'keyword' | 'ip' | 'filetype'
      content?: string
      description?: string
      status?: 'enabled' | 'disabled'
    }
    const config = await readConfig()
    if (!config.networkBlacklist) {
      ctx.status = 404
      ctx.body = { error: 'Blacklist not found' }
      return
    }
    const rule = config.networkBlacklist.rules.find((r: any) => r.id === id)
    if (!rule) {
      ctx.status = 404
      ctx.body = { error: 'Rule not found' }
      return
    }
    if (name !== undefined) rule.name = name
    if (type !== undefined) rule.type = type
    if (content !== undefined) rule.content = content
    if (description !== undefined) rule.description = description
    if (status !== undefined) rule.status = status
    rule.updatedAt = new Date().toISOString()
    await writeConfig(config)
    ctx.body = rule
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
})

blacklistRoutes.delete('/network-blacklist/rules/:id', async (ctx) => {
  try {
    const { id } = ctx.params
    const config = await readConfig()
    if (!config.networkBlacklist) {
      ctx.status = 404
      ctx.body = { error: 'Blacklist not found' }
      return
    }
    const idx = config.networkBlacklist.rules.findIndex((r: any) => r.id === id)
    if (idx === -1) {
      ctx.status = 404
      ctx.body = { error: 'Rule not found' }
      return
    }
    config.networkBlacklist.rules.splice(idx, 1)
    await writeConfig(config)
    ctx.body = { success: true }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
})

export { blacklistRoutes }