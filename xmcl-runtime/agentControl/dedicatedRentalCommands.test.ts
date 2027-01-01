import { describe, expect, it, vi } from 'vitest'
import { commandByName, type ControlDeps } from './registry'
import type { LauncherPort } from './port'
import { createServiceLauncherPort, type XmclControlServices } from './servicePort'
import { TaskBook } from './tasks'

function makeDeps(portOverrides: Partial<LauncherPort> = {}): ControlDeps {
  const port = {
    listInstances: vi.fn().mockResolvedValue([]),
    instanceRoot: vi.fn(),
    createInstance: vi.fn(),
    deleteInstance: vi.fn(),
    listAccounts: vi.fn().mockResolvedValue([]),
    ...portOverrides,
  } as unknown as LauncherPort
  return {
    port,
    changesRoot: '/tmp/xmcl-test-changes',
    tasks: new TaskBook(),
    signal: new AbortController().signal,
  }
}

describe('agentControl dedicated_server_* commands', () => {
  it('stops only the specified generation with the UI retry key', async () => {
    const stop = vi.fn().mockResolvedValue({ stage: 'stopping' })
    const port = createServiceLauncherPort({
      instances: {},
      logs: {},
      dedicatedRental: { stopDedicatedRentalService: stop },
    } as unknown as XmclControlServices)
    const deps = makeDeps(port)
    const cmd = commandByName('dedicated_server_stop')!
    const serviceId = 'dsvc_1'
    for (const generation of [undefined, null, 0, -1, 1.5, '3', Number.MAX_SAFE_INTEGER + 1]) {
      expect((await cmd.run({ serviceId, generation }, deps)).ok).toBe(false)
    }
    await expect(port.stopDedicatedRentalService!({ serviceId, generation: 0 })).rejects.toThrow('invalid_generation')
    expect(stop).not.toHaveBeenCalled()
    for (const generation of [3, 3, 4]) {
      expect((await cmd.run({ serviceId, generation, idempotencyKey: 'legacy' }, deps)).ok).toBe(true)
    }
    expect(stop.mock.calls).toEqual([
      [serviceId, 'stop-dsvc_1-g3', 3],
      [serviceId, 'stop-dsvc_1-g3', 3],
      [serviceId, 'stop-dsvc_1-g4', 4],
    ])
  })

  it('registers all 14 dedicated_server_* commands and executes them against LauncherPort', async () => {
    const mockCatalog = {
      offers: [{ offerId: 'camp-tpe', version: 1, displayName: 'Camp' }],
      dnsBaseDomain: 'play.xmcl.app',
      recommendedRegionCode: 'cn-taiwan-2',
    }
    const mockService = {
      serviceId: 'dsvc_1',
      name: 'My SMP',
      status: 'active',
    }
    const mockAlloc = { allocationId: 'alloc_1', stage: 'creating' }

    const deps = makeDeps({
      getDedicatedRentalCatalog: vi.fn().mockResolvedValue(mockCatalog),
      listDedicatedRentalServices: vi.fn().mockResolvedValue([mockService]),
      getDedicatedRentalService: vi.fn().mockResolvedValue({ service: mockService }),
      getDedicatedRentalConsole: vi.fn().mockResolvedValue({
        allocationId: 'alloc_1',
        stage: 'ready',
        lines: ['Done!'],
        onlinePlayers: 1,
        onlinePlayerNames: ['Steve'],
      }),
      getDedicatedRentalDiagnostics: vi.fn().mockResolvedValue({
        allocationId: 'alloc_1',
        stage: 'failed',
        exitCode: 137,
        oomKilled: true,
        consoleTail: ['Killed'],
        crashReports: [],
      }),
      getDedicatedRentalWorldDownload: vi.fn().mockResolvedValue({
        url: 'https://blob.example/world.tar.zst',
        revisionId: 'rev_1',
        sizeBytes: 512,
        sha256: 'a'.repeat(64),
        committedAt: '2026-01-01T00:00:00Z',
        expiresAt: '2026-01-01T01:00:00Z',
      }),
      createDedicatedRentalService: vi.fn().mockResolvedValue(mockService),
      updateDedicatedRentalService: vi.fn().mockResolvedValue(mockService),
      deployInstanceToDedicatedRental: vi.fn().mockResolvedValue({
        service: mockService,
        minecraftVersion: '1.21.1',
        loaderKind: 'fabric',
        loaderVersion: '0.16.10',
        remoteModCount: 10,
        bundledModCount: 1,
        bundledConfigCount: 3,
        bundleSizeBytes: 2048,
        skippedClientOnlyMods: ['sodium.jar'],
      }),
      startDedicatedRentalService: vi.fn().mockResolvedValue(mockAlloc),
      advanceDedicatedRentalService: vi.fn().mockResolvedValue({ allocationId: 'alloc_1', stage: 'bootstrapping' }),
      stopDedicatedRentalService: vi.fn().mockResolvedValue({ allocationId: 'alloc_1', stage: 'stopping' }),
      sendDedicatedRentalConsoleCommand: vi.fn().mockResolvedValue({ ok: true, commandId: 'cmd_1' }),
      resetDedicatedRentalWorld: vi.fn().mockResolvedValue(mockService),
      cancelDedicatedRentalService: vi.fn().mockResolvedValue({ ...mockService, status: 'cancelled' }),
    })

    const cases: Array<[string, Record<string, unknown>]> = [
      ['dedicated_server_catalog', {}],
      ['dedicated_server_list', {}],
      ['dedicated_server_get', { serviceId: 'dsvc_1' }],
      ['dedicated_server_console_read', { serviceId: 'dsvc_1' }],
      ['dedicated_server_diagnostics_read', { serviceId: 'dsvc_1' }],
      ['dedicated_server_world_download', { serviceId: 'dsvc_1' }],
      ['dedicated_server_create', { offerId: 'camp-tpe', offerVersion: 1, name: 'My SMP' }],
      ['dedicated_server_update', { serviceId: 'dsvc_1', difficulty: 'hard', idleAutoStopMinutes: 20 }],
      ['dedicated_server_deploy_instance', { serviceId: 'dsvc_1', onlineMode: true }],
      ['dedicated_server_start', { serviceId: 'dsvc_1' }],
      ['dedicated_server_advance', { serviceId: 'dsvc_1', action: 'reconcile' }],
      ['dedicated_server_stop', { serviceId: 'dsvc_1', generation: 3 }],
      ['dedicated_server_console_command', { serviceId: 'dsvc_1', command: 'op Steve' }],
      ['dedicated_server_world_reset', { serviceId: 'dsvc_1' }],
      ['dedicated_server_cancel', { serviceId: 'dsvc_1' }],
    ]

    for (const [name, args] of cases) {
      const cmd = commandByName(name)
      expect(cmd, `Command ${name} should be registered`).toBeDefined()
      const res = await cmd!.run(args, deps)
      expect(res.ok, `Command ${name} should succeed`).toBe(true)
    }
  })

  it('returns unavailable error with clear hint when DedicatedRentalService is not wired', async () => {
    const deps = makeDeps()
    const cmd = commandByName('dedicated_server_list')!
    const res = await cmd.run({}, deps)
    expect(res.ok).toBe(false)
    if (!res.ok) {
      expect(res.error.code).toBe('unavailable')
      expect(res.error.message).toContain('Sign in')
    }
  })

  it('validates schemas strictly and rejects unknown keys or invalid enums', async () => {
    const deps = makeDeps({
      advanceDedicatedRentalService: vi.fn(),
      updateDedicatedRentalService: vi.fn(),
    })

    const advRes = await commandByName('dedicated_server_advance')!.run(
      { serviceId: 'dsvc_1', action: 'invalid' },
      deps,
    )
    expect(advRes.ok).toBe(false)
    if (!advRes.ok) expect(advRes.error.code).toBe('validation')

    const updRes = await commandByName('dedicated_server_update')!.run(
      { serviceId: 'dsvc_1', unknownField: 123 },
      deps,
    )
    expect(updRes.ok).toBe(false)
    if (!updRes.ok) expect(updRes.error.code).toBe('validation')
  })
})
