import { readdir } from 'fs-extra'
import { join } from 'path'
import { LaunchServiceKey, commands as defaultCommands, registerBuiltinCommands } from '@xmcl/runtime-api'
import { LauncherAppPlugin } from '../app'
import type { LaunchService } from '../launch'
import { BackendCommandHost } from './BackendCommandHost'
import { kCommandHost } from './kCommandHost'
import { runCli, shouldDeferWindow } from './cliDriver'

async function countMods(instancePath: string): Promise<number> {
  try {
    const entries = await readdir(join(instancePath, 'mods'))
    return entries.length
  } catch {
    return 0
  }
}

export const pluginCli: LauncherAppPlugin = async (app) => {
  const logger = app.getLogger('Cli')
  registerBuiltinCommands()

  if (shouldDeferWindow(process.argv, defaultCommands)) {
    app.deferredWindowOpen = true
  }

  const hostPromise = app.registry.get(kCommandHost)
  let headlessExitHookPromise: Promise<LaunchService> | undefined
  let activeDispatches = 0
  let pendingHeadlessQuit = false

  const revealDeferredWindow = () => {
    pendingHeadlessQuit = false
    app.deferredWindowOpen = false
    app.controller.requireFocus()
  }

  const resolveLaunchService = async (host: BackendCommandHost): Promise<LaunchService> => {
    if (typeof host.resolveService === 'function') {
      try {
        return await host.resolveService(LaunchServiceKey as any) as unknown as LaunchService
      } catch {
        const { LaunchService } = await import('../launch')
        return app.registry.getOrCreate(LaunchService)
      }
    }
    const { LaunchService } = await import('../launch')
    return app.registry.getOrCreate(LaunchService)
  }

  const ensureHeadlessGameExitHook = (host: BackendCommandHost): Promise<LaunchService> => {
    if (!headlessExitHookPromise) {
      headlessExitHookPromise = resolveLaunchService(host).then((launchService) => {
        launchService.on('minecraft-exit', (status) => {
          if (!app.deferredWindowOpen) return
          if (launchService.getProcesses().length > 0) return
          if (status.crashReport || status.code !== 0) {
            revealDeferredWindow()
            return
          }
          if (activeDispatches > 0) {
            pendingHeadlessQuit = true
            return
          }
          app.quit()
        })
        return launchService
      }).catch((e) => {
        headlessExitHookPromise = undefined
        throw e
      })
    }
    return headlessExitHookPromise
  }

  const flushPendingHeadlessQuit = async (host: BackendCommandHost) => {
    if (!pendingHeadlessQuit || activeDispatches > 0) return
    pendingHeadlessQuit = false
    if (!app.deferredWindowOpen) return
    const launchService = await ensureHeadlessGameExitHook(host)
    if (app.deferredWindowOpen && launchService.getProcesses().length === 0) {
      app.quit()
    }
  }

  const createEnrichInput = (host: BackendCommandHost) => async (
    commandId: string,
    input: Record<string, unknown>,
  ): Promise<Record<string, unknown>> => {
    if (commandId === 'instance.launch') {
      if (app.deferredWindowOpen && !input.dry) {
        await ensureHeadlessGameExitHook(host)
      }
      if (input.modCount === undefined) {
        const inst = typeof input.instance === 'string' ? input.instance : ''
        if (inst) input.modCount = await countMods(inst)
      }
    }
    return input
  }

  const runTrackedCli = async (host: BackendCommandHost, argv?: ReadonlyArray<string>) => {
    activeDispatches++
    try {
      return await runCli(host, {
        argv,
        logger,
        enrichInput: createEnrichInput(host),
      })
    } finally {
      activeDispatches--
    }
  }

  app.waitEngineReady().then(async () => {
    try {
      const host = await hostPromise
      const result = await runTrackedCli(host)
      if (!result.handled) {
        if (app.deferredWindowOpen) {
          revealDeferredWindow()
        }
        return
      }

      if (app.deferredWindowOpen) {
        const isLaunch = result.parsed.kind === 'command' && result.parsed.commandId === 'instance.launch'
        const isDryLaunch = isLaunch && Boolean(result.parsed.kind === 'command' && result.parsed.input.dry)
        if (isLaunch && !isDryLaunch) {
          if (result.exitCode !== 0) {
            revealDeferredWindow()
          } else {
            await flushPendingHeadlessQuit(host)
          }
        } else {
          pendingHeadlessQuit = false
          app.exit(result.exitCode)
        }
      }
    } catch (e) {
      logger.error(e as Error)
      if (app.deferredWindowOpen) {
        revealDeferredWindow()
      }
    }
  })

  app.on('second-instance', async (argv) => {
    try {
      const host = await hostPromise
      const result = await runTrackedCli(host, argv)
      if (result.handled && result.exitCode !== 0 && result.parsed.kind === 'command' && result.parsed.commandId === 'instance.launch') {
        revealDeferredWindow()
        return
      }
      await flushPendingHeadlessQuit(host)
    } catch (e) {
      logger.error(e as Error)
    }
  })
}
