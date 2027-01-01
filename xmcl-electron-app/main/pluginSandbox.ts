import { dirname } from 'path'
import type { LauncherAppPlugin } from '~/app'
import { registerSandboxProvider } from '~/launch/sandboxPolicy'
import { createSandboxSpawn, getSandboxModule, type SandboxEnvNative } from './utils/sandbox'

/** Only Electron knows how to prepare the native executor. LaunchService owns fallback policy. */
export const pluginSandbox: LauncherAppPlugin = (app) => {
  let cached: Promise<SandboxEnvNative> | undefined
  registerSandboxProvider(app, async input => {
    if (input.prependCommand?.trim()) return 'unsupported-launch'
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
    return ops => {
      ops.spawn = createSandboxSpawn(env, {
        gamePath: ops.gamePath,
        resourcePath: ops.resourcePath ?? ops.gamePath,
        javaPath: ops.javaPath,
        readOnlyPaths: [dirname(dirname(ops.javaPath))],
        extraEnvironment: input.env,
        useLinuxGameEnvironment: app.platform.os === 'linux',
      })
    }
  })
}
