import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, test } from 'vitest'
import { resolveAgentControlConfig } from './agentControlConfig'
import { createAgentControlRuntime } from './runtime'
import type { LauncherPort } from './port'

const quiet = { log() {}, warn() {}, error() {} }
let directory = ''

afterEach(async () => {
  if (directory) await rm(directory, { recursive: true, force: true })
})

function enabledConfig() {
  return resolveAgentControlConfig({
    agentControlEnabled: true,
    agentControlPort: 0,
  }, {})
}

describe('agent control runtime', () => {
  test('turning the server off stops listening', async () => {
    directory = await mkdtemp(join(tmpdir(), 'xmcl-agent-control-'))
    const runtime = createAgentControlRuntime({
      directory,
      logger: quiet,
      createPort: async () => ({}) as LauncherPort,
    })
    const enabled = enabledConfig()
    await runtime.apply(enabled)
    const listening = await runtime.getStatus(enabled)
    expect(listening.listening).toBe(true)
    expect(listening.endpoint).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/mcp$/)
    const response = await fetch(listening.endpoint, { method: 'GET' })
    expect(response.status).toBeGreaterThan(0)
    const pair = await fetch(listening.endpoint.replace(/\/mcp$/, '/pair'), { method: 'POST' })
    expect(pair.status).toBe(404)
    await runtime.apply({ ...enabled, enabled: false })
    const stopped = await runtime.getStatus({ ...enabled, enabled: false })
    expect(stopped.listening).toBe(false)
    expect(stopped.endpoint).toBe('')
    await expect(fetch(listening.endpoint, { method: 'GET' })).rejects.toThrow()
    await runtime.stop()
  })

  test('a loopback client can call tools without a bearer', async () => {
    directory = await mkdtemp(join(tmpdir(), 'xmcl-agent-open-'))
    const runtime = createAgentControlRuntime({
      directory,
      logger: quiet,
      createPort: async () => ({
        async listInstances() {
          return []
        },
      }) as unknown as LauncherPort,
    })
    const enabled = enabledConfig()
    await runtime.apply(enabled)
    const status = await runtime.getStatus(enabled)
    const origin = new URL(status.endpoint).origin
    const response = await fetch(status.endpoint, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        origin,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-03-26',
          capabilities: {},
          clientInfo: { name: 'open', version: '0' },
        },
      }),
    })
    expect(response.status).toBe(200)
    await runtime.stop()
  })
})
