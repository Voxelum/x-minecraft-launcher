import { dirname } from 'path'
import { LauncherAppPlugin } from '~/app'
import { LaunchService } from '~/launch'
import { kSettings } from '~/settings'
import { createSandboxSpawn, getSandboxModule, SandboxEnvNative } from './utils/sandbox'

export const pluginSandbox: LauncherAppPlugin = async (app) => {
  const logger = app.getLogger('Sandbox')
  let cachedEnv: Promise<SandboxEnvNative> | undefined

  const getOrCreateEnv = () => {
    if (!cachedEnv) {
      const mod = getSandboxModule()
      if (!mod) {
        return Promise.reject(new Error('Sandbox native module (sandbox.node) is not available on this platform'))
      }
      // In Electron dev mode (unpackaged), `process.execPath` is electron.exe which requires the entry script path before `--modrinth-sandbox-helper`.
      if (process.platform === 'win32' && !process.defaultApp && mod.JsSandboxEnv.createWithHelper) {
        cachedEnv = mod.JsSandboxEnv.create()
      } else if (process.platform === 'win32' && process.defaultApp && process.argv[1] && mod.JsSandboxEnv.createWithHelper) {
        cachedEnv = mod.JsSandboxEnv.createWithHelper(process.execPath, [process.argv[1], mod.getHelperArg()])
      } else {
        cachedEnv = mod.JsSandboxEnv.create()
      }
    }
    return cachedEnv
  }

  app.registry.get(LaunchService).then((launchService) => {
    launchService.registerMiddleware({
      name: 'modrinth-sandbox',
      async onBeforeLaunch(input, payload) {
        if (payload.side !== 'client') return
        const settings = await app.registry.get(kSettings)
        if (!settings.enableSandbox) return

        const ops = payload.options
        if (ops.extraExecOption?.shell || (Array.isArray(ops.prependCommand) ? ops.prependCommand.length > 0 : Boolean(ops.prependCommand?.trim()))) {
          logger.warn('Prepend command / shell launch is not supported with process sandbox; falling back to unsandboxed launch')
          return
        }

        const mod = getSandboxModule()
        if (!mod) {
          logger.warn('Process sandbox is enabled in settings, but sandbox.node is not available; falling back to unsandboxed launch')
          return
        }

        try {
          const env = await getOrCreateEnv()
          const javaDir = dirname(dirname(ops.javaPath))
          ops.spawn = createSandboxSpawn(env, {
            gamePath: ops.gamePath,
            resourcePath: ops.resourcePath ?? ops.gamePath,
            javaPath: ops.javaPath,
            readOnlyPaths: [javaDir],
            extraEnvironment: input.env,
            useLinuxGameEnvironment: app.platform.os === 'linux',
          })
          logger.log(`Enabled modrinth-sandbox for client launch (gamePath=${ops.gamePath})`)
        } catch (err) {
          logger.warn('Failed to initialize modrinth-sandbox environment; falling back to unsandboxed launch', err as Error)
        }
      },
    })
  })
}
