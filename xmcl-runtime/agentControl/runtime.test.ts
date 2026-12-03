import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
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

  test('a successful pair removes the spent code, and revoke writes a new one', async () => {
    directory = await mkdtemp(join(tmpdir(), 'xmcl-agent-pair-'))
    const runtime = createAgentControlRuntime({
      directory,
      logger: quiet,
      createPort: async () => ({
        async listInstances() {
          return []
        },
      }) as unknown as LauncherPort,
    })
    const enabled = resolveAgentControlConfig({
      agentControlEnabled: true,
      agentControlPort: 0,
      agentControlAllowNewInstances: true,
      agentControlWritableRoots: ['config', 'kubejs', 'defaultconfigs', 'scripts'],
      agentControlInstanceIds: [],
    }, {})
    await runtime.apply(enabled)
    const codePath = join(directory, 'pairing-code')
    const firstCode = (await readFile(codePath, 'utf8')).trim()
    const before = await runtime.getStatus(enabled)
    const paired = await fetch(`${before.endpoint.replace(/\/mcp$/, '')}/pair`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code: firstCode }),
    })
    expect(paired.status).toBe(200)
    await expect(stat(codePath)).rejects.toThrow()
    const after = await runtime.getStatus(enabled)
    expect(after.pairingCodePresent).toBe(false)
    expect(after.session).toBe('paired')
    await runtime.revokeSession(enabled)
    const reissued = (await readFile(codePath, 'utf8')).trim()
    const mode = (await stat(codePath)).mode & 0o777
    expect(reissued.length).toBeGreaterThan(0)
    expect(reissued).not.toBe(firstCode)
    expect(mode).toBe(0o600)
    const again = await runtime.getStatus(enabled)
    expect(again.pairingCodePresent).toBe(true)
    expect(again.session).toBe('pairing')
    await runtime.stop()
  })
})
