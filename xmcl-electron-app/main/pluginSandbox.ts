import { accessSync, constants, statSync } from 'fs'
import { delimiter, dirname, isAbsolute, join, resolve } from 'path'
import type { LauncherAppPlugin } from '~/app'
import { registerSandboxProvider } from '~/launch/sandboxPolicy'
import { splitCommandLine } from '~/launch/utils/cmd'
import { createSandboxEnv, createSandboxRunnerSpawn, createSandboxSpawn, getSandboxModule, type SandboxEnvNative } from './utils/sandbox'

function getPrependTokens(command: string | undefined): string[] {
  if (!command?.trim()) return []
  return splitCommandLine(command).filter(token => token.trim().length > 0)
}

/**
 * Direct argv cannot preserve shell operators, expansion or globbing. Commands
 * that need shell parsing stay on the existing confirmation fallback path.
 */
function requiresShell(command: string): boolean {
  let quote: '"' | "'" | undefined
  for (let i = 0; i < command.length; i += 1) {
    const ch = command[i]
    if (quote) {
      if (ch === '\\' && quote === '"' && process.platform !== 'win32') {
        i += 1
        continue
      }
      if (ch === quote) {
        quote = undefined
      } else if (quote === '"' && process.platform !== 'win32' && (ch === '$' || ch === '`')) {
        return true
      } else if (quote === '"' && process.platform === 'win32' && (ch === '%' || ch === '!')) {
        return true
      }
      continue
    }
    if (ch === '"' || (ch === "'" && process.platform !== 'win32')) {
      quote = ch
      continue
    }
    if (process.platform === 'win32') {
      if ('%^&|<>()!'.includes(ch)) return true
    } else if ('|&;<>()$`\\\n\r*?[]~'.includes(ch)) {
      return true
    }
  }
  return quote !== undefined
}

function isUnsupportedPrepend(command: string, tokens: string[]): boolean {
  if (requiresShell(command)) return true
  if (process.platform !== 'win32') return false
  const executable = tokens[0].toLowerCase()
  return executable.endsWith('.cmd') || executable.endsWith('.bat')
}

function isExecutableFile(file: string): boolean {
  try {
    if (!statSync(file).isFile()) return false
    if (process.platform !== 'win32') accessSync(file, constants.X_OK)
    return true
  } catch {
    return false
  }
}

function withExecutableExtensions(executable: string, env: NodeJS.ProcessEnv | undefined): string[] {
  if (process.platform !== 'win32') return [executable]
  const envRecord = env as Record<string, string | undefined> | undefined
  const pathExt = (envRecord?.PATHEXT ?? process.env['PATHEXT'] ?? '.EXE;.CMD;.BAT;.COM')
    .split(';')
    .filter(Boolean)
  if (pathExt.some(ext => executable.toLowerCase().endsWith(ext.toLowerCase()))) {
    return [executable]
  }
  return [executable, ...pathExt.map(ext => executable + ext)]
}

/**
 * The native sandbox validates that the executable path exists before it
 * mounts it, so bare names must be resolved with the effective PATH first.
 */
export function resolvePrependExecutable(
  executable: string,
  env: NodeJS.ProcessEnv | undefined,
  cwd: string,
): string | undefined {
  if (!executable) return undefined
  const envRecord = env as Record<string, string | undefined> | undefined
  const pathValue = envRecord?.PATH ?? envRecord?.Path ?? process.env['PATH'] ?? process.env['Path'] ?? ''
  const hasPathSeparator = executable.includes('/') || executable.includes('\\')

  if (isAbsolute(executable) || hasPathSeparator) {
    const absolute = isAbsolute(executable) ? executable : resolve(cwd, executable)
    return withExecutableExtensions(absolute, env).find(isExecutableFile)
  }

  for (const dir of pathValue.split(delimiter)) {
    if (!dir) continue
    const base = join(isAbsolute(dir) ? dir : resolve(cwd, dir), executable)
    const found = withExecutableExtensions(base, env).find(isExecutableFile)
    if (found) return found
  }
  return undefined
}

/** Only Electron knows how to prepare the native executor. LaunchService owns fallback policy. */
export const pluginSandbox: LauncherAppPlugin = (app) => {
  let cached: Promise<SandboxEnvNative> | undefined
  const logger = app.getLogger('Sandbox')

  registerSandboxProvider(app, async input => {
    const prependCommand = input.prependCommand?.trim() ?? ''
    const prependTokens = getPrependTokens(input.prependCommand)
    if (prependTokens.length > 0 && isUnsupportedPrepend(prependCommand, prependTokens)) {
      return 'unsupported-launch'
    }

    const mod = getSandboxModule()
    if (!mod) return 'module-missing'
    let env: SandboxEnvNative
    try {
      cached ??= createSandboxEnv(mod)
      env = await cached
    } catch (e) {
      cached = undefined
      logger.warn('Failed to initialize process sandbox', e as Error)
      return 'init-failed'
    }

    return ops => {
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
        return
      }

      // The sandbox and runner spawns receive argv directly, so shell quoting
      // of the prepend command must be disabled.
      ops.extraExecOption = { ...ops.extraExecOption, shell: false }

      if (input.prependCommandSource === 'settings') {
        // User-authored global / Java-profile prepend commands run outside the
        // sandbox and wrap the sandboxed Java through the hidden runner.
        ops.spawn = createSandboxRunnerSpawn({
          gamePath: ctx.gamePath,
          resourcePath: ctx.resourcePath,
          javaPath: ctx.javaPath,
          readOnlyPaths: ctx.readOnlyPaths,
          extraEnvironment: ctx.extraEnvironment,
          useLinuxGameEnvironment: ctx.useLinuxGameEnvironment,
        }, prependTokens.length)
      } else {
        // Instance prepend commands may come from an imported pack and are not
        // trusted. Run them inside the sandbox together with Java. The sandbox
        // executable is the prepend command, so the backend must not inject
        // JVM arguments before it.
        // Resolve bare command names first: the native backend validates that
        // the executable path exists on disk.
        const prepend = Array.isArray(ops.prependCommand)
          ? ops.prependCommand
          : typeof ops.prependCommand === 'string'
            ? splitCommandLine(ops.prependCommand)
            : []
        if (prepend.length > 0) {
          const cwd = typeof ops.extraExecOption?.cwd === 'string' ? ops.extraExecOption.cwd : ops.gamePath
          const resolved = resolvePrependExecutable(prepend[0], ops.extraExecOption?.env, cwd)
          if (resolved) {
            ops.prependCommand = [resolved, ...prepend.slice(1)]
          }
        }
        ops.spawn = createSandboxSpawn(env, {
          ...ctx,
          isJvm: false,
          javaArgIndex: prependTokens.length - 1,
        })
      }
    }
  })
}
