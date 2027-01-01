import { dirname } from 'path'
import type { LauncherAppPlugin } from '~/app'
import { registerSandboxProvider } from '~/launch/sandboxPolicy'
import { createSandboxSpawn, getSandboxModule, type SandboxEnvNative } from './utils/sandbox'
import { parsePrepend, resolvePrependExecutable } from './utils/sandboxPrepend'

/** The only supported prepend plan runs the wrapper and Java in the same native sandbox. */
export const pluginSandbox: LauncherAppPlugin = (app) => {
  let cached: Promise<SandboxEnvNative> | undefined
  registerSandboxProvider(app, async input => {
    const command = input.prependCommand?.trim() || undefined
    let prepend: string[] | undefined
    if (command) {
      // Do not silently move an inherited wrapper inside, or run any wrapper outside.
      if (input.prependCommandSource === 'settings') return 'unsupported-launch'
      const argv = parsePrepend(input.prependCommand!)
      if (!argv) return 'unsupported-launch'
      const executable = await resolvePrependExecutable(argv[0], input.gameDirectory, input.env)
      if (!executable) return 'unsupported-launch'
      prepend = [executable, ...argv.slice(1)]
    }
    const mod = getSandboxModule()
    if (!mod) return 'module-missing'
    let env: SandboxEnvNative
    try {
      cached ??= process.platform === 'win32' && process.defaultApp && process.argv[1] && mod.JsSandboxEnv.createWithHelper
        ? mod.JsSandboxEnv.createWithHelper(process.execPath, [process.argv[1], mod.getHelperArg()])
        : mod.JsSandboxEnv.create()
      env = await cached
    } catch (e) {
      cached = undefined
      app.getLogger('Sandbox').warn('Failed to initialize process sandbox', e as Error)
      return 'init-failed'
    }
    return {
      command,
      spawn(ops, java, args, options) {
        return createSandboxSpawn(env, {
          gamePath: ops.gamePath,
          resourcePath: ops.resourcePath ?? ops.gamePath,
          javaPath: ops.javaPath,
          readOnlyPaths: [dirname(dirname(ops.javaPath))],
          extraEnvironment: input.env,
          useLinuxGameEnvironment: app.platform.os === 'linux',
          prepend,
        })(java, args, options)
      },
    }
  })
}
