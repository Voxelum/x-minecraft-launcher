import { EventEmitter } from 'events'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { z } from 'zod'
import { CommandRegistry, LaunchServiceKey, createPromiseSignal, defineCommand } from '@xmcl/runtime-api'
import { ObjectFactory } from '../app/objectRegistry'
import { BackendCommandHost } from './BackendCommandHost'
import { kCommandHost } from './kCommandHost'
import { pluginCli } from './pluginCli'

class FakeLaunchService extends EventEmitter {
  processes: unknown[] = []

  getProcesses() {
    return this.processes
  }
}

function createHarness(
  argv: string[],
  onLaunch: (ctx: { launchService: FakeLaunchService }) => Promise<number | undefined> | number | undefined,
) {
  const originalArgv = process.argv
  process.argv = argv

  const launchService = new FakeLaunchService()
  const registry = new CommandRegistry()
  registry.register(defineCommand({
    id: 'instance.launch',
    title: 'Launch',
    category: 'instance',
    input: z.object({
      instance: z.string(),
      user: z.string().optional(),
      modCount: z.number().optional(),
      dry: z.boolean().optional(),
    }),
    cli: {
      name: 'launch',
      positionals: ['instance'],
      flags: {
        user: { alias: 'u' },
        modCount: { type: 'number' },
        dry: { type: 'boolean' },
      },
    },
    handler: async () => onLaunch({ launchService }),
  }))

  const appRegistry = new ObjectFactory()
  const engineReady = createPromiseSignal<void>()
  const appEmitter = new EventEmitter()
  const requireFocus = vi.fn()
  const quit = vi.fn()
  const exit = vi.fn()

  const app = Object.assign(appEmitter, {
    version: '1.0.0',
    deferredWindowOpen: false,
    registry: appRegistry,
    controller: {
      requireFocus,
    },
    getLogger: () => ({
      log: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
    }),
    waitEngineReady: () => engineReady.promise,
    quit,
    exit,
  })

  const resolveService = vi.fn(async (key: unknown) => {
    if (key === LaunchServiceKey) {
      return launchService
    }
    throw new Error(`Unexpected service key: ${String(key)}`)
  })

  const host = {
    registry,
    app,
    resolveService,
    dispatch: vi.fn(async (id: string, input: unknown) => registry.dispatch(id, input, {} as any)),
  } as unknown as BackendCommandHost

  appRegistry.register(kCommandHost, host)

  return {
    app,
    host,
    launchService,
    resolveService,
    engineReady,
    requireFocus,
    quit,
    exit,
    restoreArgv: () => {
      process.argv = originalArgv
    },
  }
}

describe('pluginCli headless minecraft-exit handling', () => {
  const originalArgv = process.argv

  beforeEach(() => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
  })

  afterEach(() => {
    process.argv = originalArgv
    vi.restoreAllMocks()
  })

  test('attaches minecraft-exit listener before dispatch and quits on immediate clean exit', async () => {
    let listenerCountDuringLaunch = 0
    const harness = createHarness(
      ['xmcl', '--no-window', 'launch', '/instances/pack', '--user', 'u1'],
      ({ launchService }) => {
        listenerCountDuringLaunch = launchService.listenerCount('minecraft-exit')
        launchService.emit('minecraft-exit', { code: 0 })
        return 1001
      },
    )

    try {
      await pluginCli(harness.app as any, {} as any)
      expect(harness.app.deferredWindowOpen).toBe(true)

      harness.engineReady.resolve()
      await vi.waitFor(() => {
        expect(harness.quit).toHaveBeenCalledTimes(1)
      })

      expect(harness.resolveService).toHaveBeenCalledWith(LaunchServiceKey)
      expect(listenerCountDuringLaunch).toBe(1)
      expect(harness.requireFocus).not.toHaveBeenCalled()
    } finally {
      harness.restoreArgv()
    }
  })

  test('reveals launcher window and does not quit on immediate nonzero exit during launch dispatch', async () => {
    let listenerCountDuringLaunch = 0
    const harness = createHarness(
      ['xmcl', '--no-window', 'launch', '/instances/pack', '--user', 'u1'],
      ({ launchService }) => {
        listenerCountDuringLaunch = launchService.listenerCount('minecraft-exit')
        launchService.emit('minecraft-exit', { code: 1 })
        return 1002
      },
    )

    try {
      await pluginCli(harness.app as any, {} as any)
      expect(harness.app.deferredWindowOpen).toBe(true)

      harness.engineReady.resolve()
      await vi.waitFor(() => {
        expect(harness.requireFocus).toHaveBeenCalledTimes(1)
      })

      expect(listenerCountDuringLaunch).toBe(1)
      expect(harness.app.deferredWindowOpen).toBe(false)
      expect(harness.quit).not.toHaveBeenCalled()
    } finally {
      harness.restoreArgv()
    }
  })

  test('reveals launcher window on immediate crash report exit even when exit code is 0', async () => {
    let listenerCountDuringLaunch = 0
    const harness = createHarness(
      ['xmcl', '--no-window', 'launch', '/instances/pack', '--user', 'u1'],
      ({ launchService }) => {
        listenerCountDuringLaunch = launchService.listenerCount('minecraft-exit')
        launchService.emit('minecraft-exit', { code: 0, crashReport: '/instances/pack/crash-reports/crash.txt' })
        return 1003
      },
    )

    try {
      await pluginCli(harness.app as any, {} as any)
      harness.engineReady.resolve()
      await vi.waitFor(() => {
        expect(harness.requireFocus).toHaveBeenCalledTimes(1)
      })

      expect(listenerCountDuringLaunch).toBe(1)
      expect(harness.quit).not.toHaveBeenCalled()
    } finally {
      harness.restoreArgv()
    }
  })
})
