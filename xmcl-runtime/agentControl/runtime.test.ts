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

describe('agent control runtime', () => {
  test('turning the server off stops listening', async () => {
    directory = await mkdtemp(join(tmpdir(), 'xmcl-agent-control-'))
    const runtime = createAgentControlRuntime({
      directory,
      logger: quiet,
      createPort: async () => ({}) as LauncherPort,
    })
    const enabled = resolveAgentControlConfig({
      agentControlEnabled: true,
      agentControlPort: 0,
      agentControlAllowNewInstances: true,
      agentControlWritableRoots: ['config', 'kubejs', 'defaultconfigs', 'scripts'],
      agentControlInstanceIds: [],
    }, {})
    await runtime.apply(enabled)
    const listening = await runtime.getStatus(enabled)
    expect(listening.listening).toBe(true)
    expect(listening.endpoint).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/mcp$/)
    expect(listening.pairingCodePresent).toBe(true)
    const response = await fetch(listening.endpoint, { method: 'GET' })
    expect(response.status).toBeGreaterThan(0)
    await runtime.apply({ ...enabled, enabled: false })
    const stopped = await runtime.getStatus({ ...enabled, enabled: false })
    expect(stopped.listening).toBe(false)
    expect(stopped.endpoint).toBe('')
    await expect(fetch(listening.endpoint, { method: 'GET' })).rejects.toThrow()
    await runtime.stop()
  })
})
