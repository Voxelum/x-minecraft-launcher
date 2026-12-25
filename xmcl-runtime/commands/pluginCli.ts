import { readdir } from 'fs-extra'
import { join } from 'path'
import { commands as defaultCommands, registerBuiltinCommands } from '@xmcl/runtime-api'
import { LauncherAppPlugin } from '../app'
import { LaunchService } from '../launch'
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

async function enrichInput(commandId: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (commandId === 'instance.launch' && input.modCount === undefined) {
    const inst = typeof input.instance === 'string' ? input.instance : ''
    if (inst) input.modCount = await countMods(inst)
  }
  return input
}

export const pluginCli: LauncherAppPlugin = async (app) => {
  const logger = app.getLogger('Cli')
  registerBuiltinCommands()

  if (shouldDeferWindow(process.argv, defaultCommands)) {
    app.deferredWindowOpen = true
  }

  const hostPromise = app.registry.get(kCommandHost)
  let headlessExitHooked = false

  const hookHeadlessGameExit = () => {
    if (headlessExitHooked) return
    headlessExitHooked = true
    app.registry.get(LaunchService).then((launchService) => {
      launchService.on('minecraft-exit', (status) => {
        if (!app.deferredWindowOpen) return
        if (launchService.getProcesses().length > 0) return
        if (status.crashReport || status.code !== 0) {
          app.controller.requireFocus()
          return
        }
        app.quit()
      })
    }).catch((e) => {
      logger.error(e as Error)
    })
  }

  app.waitEngineReady().then(async () => {
    try {
      const host = await hostPromise
      const result = await runCli(host, { logger, enrichInput })
      if (!result.handled) {
        if (app.deferredWindowOpen) {
          app.controller.requireFocus()
        }
        return
      }

      if (app.deferredWindowOpen) {
        const isLaunch = result.parsed.kind === 'command' && result.parsed.commandId === 'instance.launch'
        if (isLaunch) {
          if (result.exitCode === 0) {
            hookHeadlessGameExit()
          } else {
            app.controller.requireFocus()
          }
        } else {
          app.exit(result.exitCode)
        }
      }
    } catch (e) {
      logger.error(e as Error)
      if (app.deferredWindowOpen) {
        app.controller.requireFocus()
      }
    }
  })

  app.on('second-instance', async (argv) => {
    try {
      const host = await hostPromise
      const result = await runCli(host, { argv, logger, enrichInput })
      if (result.handled && result.exitCode !== 0 && result.parsed.kind === 'command' && result.parsed.commandId === 'instance.launch') {
        app.controller.requireFocus()
      }
    } catch (e) {
      logger.error(e as Error)
    }
  })
}
