import {
  createSandboxEnv,
  createSandboxSpawn,
  decodeSandboxRunnerMeta,
  getSandboxModule,
  SANDBOX_LAUNCH_META_ENV,
  SANDBOX_LAUNCH_RUNNER_ARG,
} from './sandbox'

/**
 * Hidden Electron mode used to run a sandboxed java process while a trusted
 * global/Java-level prepend command wraps this process from outside the
 * sandbox. See `createSandboxRunnerSpawn` in utils/sandbox.ts.
 *
 * Returns the process exit code promise when this process was launched as the
 * sandbox runner, otherwise undefined.
 */
export function runSandboxLaunchRunnerIfNeeded(): Promise<number> | undefined {
  const index = process.argv.indexOf(SANDBOX_LAUNCH_RUNNER_ARG)
  if (index === -1) return undefined
  const javaPath = process.argv[index + 1]
  const javaArgs = process.argv.slice(index + 2)
  return runSandboxLaunchRunner(javaPath, javaArgs)
}

async function runSandboxLaunchRunner(javaPath: string | undefined, javaArgs: string[]): Promise<number> {
  const metaRaw = process.env[SANDBOX_LAUNCH_META_ENV]
  // Never leak the runner metadata env var into the sandboxed process.
  delete process.env[SANDBOX_LAUNCH_META_ENV]
  if (!metaRaw) {
    throw new Error(`Missing ${SANDBOX_LAUNCH_META_ENV} for the sandbox launch runner`)
  }
  if (!javaPath) {
    throw new Error('Missing java path for the sandbox launch runner')
  }
  const meta = decodeSandboxRunnerMeta(metaRaw)
  const mod = getSandboxModule()
  if (!mod) {
    throw new Error('Sandbox native module (sandbox.node) is not available on this platform')
  }
  const env = await createSandboxEnv(mod)
  const spawn = createSandboxSpawn(env, {
    gamePath: meta.gamePath,
    resourcePath: meta.resourcePath,
    javaPath,
    readOnlyPaths: meta.readOnlyPaths,
    extraEnvironment: meta.extraEnvironment,
    useLinuxGameEnvironment: meta.useLinuxGameEnvironment,
    dieWithParent: true,
  })
  const child = await spawn(javaPath, javaArgs, {
    env: process.env,
    cwd: meta.gamePath,
  })
  const stdoutDone = forward(child.stdout, process.stdout)
  const stderrDone = forward(child.stderr, process.stderr)
  if (child.stdin) {
    process.stdin.pipe(child.stdin)
  }
  // When the launcher kills the tracked process, kill the sandboxed game too.
  const onSignal = () => {
    child.kill()
  }
  process.on('SIGINT', onSignal)
  process.on('SIGTERM', onSignal)
  try {
    const code = await new Promise<number>((resolve) => {
      child.once('exit', (code, signal) => resolve(code ?? (signal ? 1 : 0)))
      child.once('error', (err) => {
        console.error('[sandbox-runner]', err)
        resolve(1)
      })
    })
    // Flush forwarded output before this process exits.
    await Promise.all([stdoutDone, stderrDone])
    return code
  } finally {
    process.off('SIGINT', onSignal)
    process.off('SIGTERM', onSignal)
    if (child.exitCode === null && child.signalCode === null) {
      child.kill()
    }
  }
}

function forward(source: NodeJS.ReadableStream | null, target: NodeJS.WritableStream): Promise<void> {
  if (!source) return Promise.resolve()
  return new Promise<void>((resolve) => {
    source.on('data', (chunk) => {
      target.write(chunk)
    })
    source.once('end', () => resolve())
    source.once('close', () => resolve())
    source.once('error', () => resolve())
  })
}
