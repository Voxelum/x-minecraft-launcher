import { LauncherAppPlugin } from '~/app'
import { LaunchService } from '~/launch'
import { splitCommandLine } from '~/launch/utils/cmd'
import { kSettings } from '~/settings'
import { LaunchException, type LaunchOptions, type SandboxFallbackReason, type SandboxSupport } from '@xmcl/runtime-api'
import { dirname } from 'path'
import { createSandboxEnv, createSandboxRunnerSpawn, createSandboxSpawn, getSandboxModule, SandboxEnvNative } from './utils/sandbox'

function toTokens(command: string[] | string | undefined): string[] {
  if (!command) return []
  return Array.isArray(command) ? command : splitCommandLine(command)
}

function isUnsupportedPrepend(tokens: string[]) {
  if (process.platform !== 'win32') return false
  const exe = tokens[0]?.toLowerCase() ?? ''
  return exe.endsWith('.cmd') || exe.endsWith('.bat')
}

export const pluginSandbox: LauncherAppPlugin = async (app) => {
  const logger = app.getLogger('Sandbox')
  let cachedEnv: Promise<SandboxEnvNative> | undefined

  const getOrCreateEnv = () => {
    if (!cachedEnv) {
      const mod = getSandboxModule()
      if (!mod) {
        return Promise.reject(new Error('Sandbox native module (sandbox.node) is not available on this platform'))
      }
      cachedEnv = createSandboxEnv(mod)
    }
    return cachedEnv
  }

  const inspectSandbox = async (options: Pick<LaunchOptions, 'prependCommand'>): Promise<{
    env?: SandboxEnvNative
    reason?: SandboxFallbackReason
  }> => {
    const settings = await app.registry.get(kSettings)
    if (!settings.enableSandbox) return { env: undefined, reason: undefined }

    const mod = getSandboxModule()
    if (!mod) {
      logger.warn('Process sandbox is enabled in settings, but sandbox.node is not available')
      return { reason: 'module-missing' }
    }
    const prependTokens = toTokens(options.prependCommand)
    if (isUnsupportedPrepend(prependTokens)) {
      logger.warn(`Prepend command "${prependTokens[0]}" is not supported with process sandbox`)
      return { reason: 'unsupported-launch' }
    }
    try {
      const env = await getOrCreateEnv()
      return { env }
    } catch (err) {
      logger.warn('Failed to initialize modrinth-sandbox environment', err as Error)
      return { reason: 'init-failed' }
    }
  }

  app.registry.get(LaunchService).then((launchService) => {
    launchService.registerSandboxSupport(async (options): Promise<SandboxSupport> => {
      const inspected = await inspectSandbox(options)
      return inspected.reason ? { available: false, reason: inspected.reason } : { available: true }
    })

    launchService.registerMiddleware({
      name: 'modrinth-sandbox',
      async onBeforeLaunch(input, payload) {
        if (payload.side !== 'client') return
        const settings = await app.registry.get(kSettings)
        if (!settings.enableSandbox) return

        const ops = payload.options
        const prependTokens = toTokens(ops.prependCommand)
        // A shell launch without prepend cannot be wrapped by the sandbox spawn.
        const shellOnly = Boolean(ops.extraExecOption?.shell) && prependTokens.length === 0
        const inspected = await inspectSandbox(input)
        const reason = shellOnly ? 'unsupported-launch' : inspected.reason

        if (reason) {
          const message = `Process sandbox is enabled but cannot be used for this launch (${reason})`
          if (input.allowUnsandboxed) {
            logger.warn(`${message}; launching without sandbox because the user confirmed`)
            return
          }
          logger.warn(message)
          throw new LaunchException({ type: 'launchSandboxUnavailable', reason }, message)
        }

        const env = inspected.env!
        const ctx = {
          gamePath: ops.gamePath,
          resourcePath: ops.resourcePath ?? ops.gamePath,
          javaPath: ops.javaPath,
          readOnlyPaths: [dirname(dirname(ops.javaPath))],
          extraEnvironment: input.env,
          useLinuxGameEnvironment: app.platform.os === 'linux',
        }

        if (prependTokens.length === 0) {
          ops.spawn = createSandboxSpawn(env, ctx)
          logger.log(`Enabled modrinth-sandbox for client launch (gamePath=${ops.gamePath})`)
          return
        }

        // The sandbox spawn receives argv directly, so shell quoting of the
        // prepend command must be disabled.
        ops.extraExecOption = { ...ops.extraExecOption, shell: false }

        if (input.prependCommandSource === 'settings') {
          // Global / Java-profile prepend commands are user-authored and trusted:
          // run them outside the sandbox, wrapping a sandboxed java process:
          //   <prepend ...> <electron runner> --xmcl-sandbox-launch-runner <java> <args...>
          ops.spawn = createSandboxRunnerSpawn({
            gamePath: ctx.gamePath,
            resourcePath: ctx.resourcePath,
            javaPath: ctx.javaPath,
            readOnlyPaths: ctx.readOnlyPaths,
            extraEnvironment: ctx.extraEnvironment,
            useLinuxGameEnvironment: ctx.useLinuxGameEnvironment,
          }, prependTokens.length)
          logger.log(`Enabled modrinth-sandbox behind global prepend command "${prependTokens.join(' ')}"`)
        } else {
          // Instance-level prepend commands may come from an imported modpack and
          // are not trusted: run the prepend command inside the sandbox too.
          // The sandbox wraps the prepend command (which then starts java), so it
          // must not inject JVM arguments in front of the prepend command.
          ops.spawn = createSandboxSpawn(env, {
            ...ctx,
            isJvm: false,
            javaArgIndex: prependTokens.length - 1,
          })
          logger.log(`Enabled modrinth-sandbox with instance prepend command "${prependTokens.join(' ')}" inside the sandbox`)
        }
      },
    })
  })
}
