import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createSandboxRunnerSpawn,
  createSandboxSpawn,
  decodeSandboxRunnerMeta,
  encodeSandboxRunnerMeta,
  getSandboxRunnerPrefixArgs,
  SANDBOX_LAUNCH_META_ENV,
  SandboxChildNative,
  SandboxCommandOptions,
  SandboxEnvNative,
  wrapSandboxChild,
} from './sandbox'
import { resolveSandboxBinary } from '../../build/sandbox'

function createMockNativeChild(options: {
  pid?: number | null
  stdoutChunks?: Array<Buffer | null>
  stderrChunks?: Array<Buffer | null>
  exitStatus?: { success: boolean; code?: number; description: string }
} = {}): { child: SandboxChildNative; killMock: ReturnType<typeof vi.fn>; writeMock: ReturnType<typeof vi.fn>; closeMock: ReturnType<typeof vi.fn> } {
  const stdoutQueue = [...(options.stdoutChunks ?? [null])]
  const stderrQueue = [...(options.stderrChunks ?? [null])]
  let resolveWait!: (status: { success: boolean; code?: number; description: string }) => void
  const waitPromise = new Promise<{ success: boolean; code?: number; description: string }>((resolve) => {
    resolveWait = resolve
  })

  const killMock = vi.fn(async () => {
    resolveWait(options.exitStatus ?? { success: false, code: 143, description: 'killed' })
  })
  const writeMock = vi.fn(async (buf: Buffer) => buf.length)
  const closeMock = vi.fn()

  if (options.exitStatus) {
    queueMicrotask(() => resolveWait(options.exitStatus!))
  }

  const child: SandboxChildNative = {
    pid: options.pid === undefined ? 4242 : options.pid,
    getSandboxHandle: () => ({
      exposePath: () => ({ kind: 'direct' }),
      isPathReadable: () => true,
      isPathWritable: () => false,
      isPathRiskyOrBlocked: () => false,
    }),
    tryWait: async () => null,
    wait: () => waitPromise,
    kill: killMock,
    writeStdin: writeMock,
    closeStdin: closeMock,
    readStdout: async () => (stdoutQueue.length > 0 ? stdoutQueue.shift()! : null),
    readStderr: async () => (stderrQueue.length > 0 ? stderrQueue.shift()! : null),
  }

  return { child, killMock, writeMock, closeMock }
}

describe('sandbox utils', () => {
  beforeEach(() => {
    vi.stubEnv('HOME', '/xmcl-sandbox-test-home')
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('wraps SandboxChildNative with ChildProcess surface (pid, streams, unref/ref, kill, exit)', async () => {
    const { child, killMock, writeMock, closeMock } = createMockNativeChild({
      pid: 9876,
      stdoutChunks: [Buffer.from('hello '), Buffer.from('world'), null],
      stderrChunks: [Buffer.from('warn'), null],
    })

    const proc = wrapSandboxChild(child)
    expect(proc.pid).toBe(9876)
    expect(typeof proc.unref).toBe('function')
    expect(typeof proc.ref).toBe('function')
    expect(proc.unref()).toBe(proc)
    expect(proc.ref()).toBe(proc)

    const outChunks: Buffer[] = []
    const errChunks: Buffer[] = []
    const stdoutEnded = new Promise<void>((resolve) => {
      proc.stdout?.on('data', (c: Buffer) => outChunks.push(c))
      proc.stdout?.once('end', resolve)
    })
    const stderrEnded = new Promise<void>((resolve) => {
      proc.stderr?.on('data', (c: Buffer) => errChunks.push(c))
      proc.stderr?.once('end', resolve)
    })

    await new Promise<void>((resolve) => {
      proc.stdin?.end('ping', () => resolve())
    })
    expect(writeMock).toHaveBeenCalledTimes(1)
    expect(closeMock).toHaveBeenCalledTimes(1)

    const exitPromise = new Promise<number | null>((resolve) => {
      proc.once('exit', (code) => resolve(code))
    })
    expect(proc.kill()).toBe(true)
    expect(proc.killed).toBe(true)
    expect(killMock).toHaveBeenCalledTimes(1)

    const [code] = await Promise.all([exitPromise, stdoutEnded, stderrEnded])
    expect(code).toBe(143)
    expect(Buffer.concat(outChunks).toString('utf8')).toBe('hello world')
    expect(Buffer.concat(errChunks).toString('utf8')).toBe('warn')
  })

  it('isolates host process.env, forwards only allowlisted GPU + explicit env vars, and redirects native extract tmpdirs', async () => {
    let capturedCmd: SandboxCommandOptions | undefined
    const { child } = createMockNativeChild({
      pid: 1234,
      exitStatus: { success: true, code: 0, description: 'exitcode=0' },
    })
    const mockEnv: SandboxEnvNative = {
      spawn: vi.fn(async (cmd) => {
        capturedCmd = cmd
        return child
      }),
    }

    const gamePath = '/instances/my-mc'
    const resourcePath = '/data/xmcl'
    const sandboxTmp = join(gamePath, '.sandbox-tmp')
    const skinsDir = join(resourcePath, 'assets', 'skins')

    const spawnFn = createSandboxSpawn(mockEnv, {
      gamePath,
      resourcePath,
      javaPath: '/jre/bin/java',
      readOnlyPaths: ['/jre'],
      extraEnvironment: { CUSTOM_MOD_FLAG: 'enabled' },
    })

    const proc = await spawnFn(
      '/jre/bin/java',
      [
        '-Djna.tmpdir=/data/xmcl/versions/1.20.1/natives',
        '-Dorg.lwjgl.system.SharedLibraryExtractPath=/data/xmcl/versions/1.20.1/natives',
        '-Dio.netty.native.workdir=/data/xmcl/versions/1.20.1/natives',
        '-Xmx2G',
      ],
      {
        cwd: gamePath,
        env: {
          SECRET_HOST_TOKEN: 'must-not-leak',
          AWS_SECRET_ACCESS_KEY: 'must-not-leak',
          DRI_PRIME: '1',
          __NV_PRIME_RENDER_OFFLOAD: '1',
        },
      },
    )

    expect(proc.pid).toBe(1234)
    expect(capturedCmd).toBeDefined()
    expect(capturedCmd!.isJvm).toBe(true)
    expect(capturedCmd!.allowNetwork).toBe(true)
    expect(capturedCmd!.readOnlyPaths).toEqual([resourcePath, '/jre'])
    expect(capturedCmd!.readWritePaths).toEqual([gamePath, skinsDir])
    expect(capturedCmd!.ensureDirsExist).toEqual([skinsDir, sandboxTmp])
    expect(capturedCmd!.args).toEqual([
      `-Djna.tmpdir=${sandboxTmp}`,
      `-Dorg.lwjgl.system.SharedLibraryExtractPath=${sandboxTmp}`,
      `-Dio.netty.native.workdir=${sandboxTmp}`,
      '-Xmx2G',
    ])
    expect(capturedCmd!.extraEnvironment).toEqual({
      INSIDE_MODRINTH_SANDBOX: '1',
      DRI_PRIME: '1',
      __NV_PRIME_RENDER_OFFLOAD: '1',
      CUSTOM_MOD_FLAG: 'enabled',
    })
    expect(capturedCmd!.extraEnvironment).not.toHaveProperty('SECRET_HOST_TOKEN')
    expect(capturedCmd!.extraEnvironment).not.toHaveProperty('AWS_SECRET_ACCESS_KEY')
    expect(capturedCmd!.passthroughEnvironment).toContain('HOME')
  })

  it.runIf(process.platform === 'linux')('exposes only the MangoHUD config file as a read-only path', async () => {
    const home = mkdtempSync(join(tmpdir(), 'xmcl-mangohud-'))
    const config = join(home, '.config', 'MangoHud', 'MangoHud.conf')
    const sibling = join(home, '.config', 'gh', 'config.yml')
    mkdirSync(join(home, '.config', 'MangoHud'), { recursive: true })
    mkdirSync(join(home, '.config', 'gh'), { recursive: true })
    writeFileSync(config, 'fps=1\n')
    writeFileSync(sibling, 'not whitelisted\n')
    vi.stubEnv('HOME', home)

    try {
      let capturedCmd: SandboxCommandOptions | undefined
      const spawn = vi.fn(async (cmd: SandboxCommandOptions) => {
        capturedCmd = cmd
        return createMockNativeChild().child
      })
      const run = createSandboxSpawn({ spawn }, {
        gamePath: '/instances/my-mc',
        resourcePath: '/data/xmcl',
        javaPath: '/jre/bin/java',
        readOnlyPaths: ['/jre'],
      })
      await run('/jre/bin/java', [], { env: {} })

      expect(capturedCmd!.readOnlyPaths).toEqual(['/data/xmcl', '/jre', config])
      expect(capturedCmd!.readOnlyPaths).not.toContain(sibling)
      expect(capturedCmd!.readWritePaths).not.toContain(config)
    } finally {
      rmSync(home, { recursive: true, force: true })
    }
  })

  it('uses the prepared Linux display instead of re-inheriting host or instance values', async () => {
    const { child } = createMockNativeChild()
    const spawn = vi.fn(async (_cmd: SandboxCommandOptions) => child)
    const run = createSandboxSpawn({ spawn }, {
      gamePath: '/game', resourcePath: '/res', javaPath: '/java', useLinuxGameEnvironment: true,
      extraEnvironment: { WAYLAND_DISPLAY: 'wayland-0', EGL_PLATFORM: 'wayland', LD_LIBRARY_PATH: '/app/opt/xmcl:' },
    })
    await run('/java', [], { env: { DISPLAY: ':1', XAUTHORITY: '/run/user/1000/xauth', SECRET: 'private' } })
    const [cmd] = spawn.mock.calls[0]
    expect(cmd.passthroughEnvironment).not.toContain('WAYLAND_DISPLAY')
    expect(cmd.passthroughEnvironment).not.toContain('DISPLAY')
    expect(cmd.extraEnvironment).toEqual({
      INSIDE_MODRINTH_SANDBOX: '1', DISPLAY: ':1', XAUTHORITY: '/run/user/1000/xauth',
    })
  })

  it('returns undefined for unsupported architecture in resolveSandboxBinary', async () => {
    await expect(resolveSandboxBinary('win32', 'ia32')).resolves.toBeUndefined()
  })

  it.skipIf(!process.env.XMCL_SANDBOX_E2E)(
    'downloads and verifies sandbox.node from GitHub Releases and spawns a real sandboxed process',
    async () => {
      const binaryPath = await resolveSandboxBinary(process.platform, process.arch)
      expect(binaryPath).toBeTruthy()

      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const mod = require(binaryPath!)
      expect(mod.getHelperArg()).toBe('--modrinth-sandbox-helper')
      expect(mod.runHelperDefault()).toBe(false)

      const env = await mod.JsSandboxEnv.create()
      const spawn = createSandboxSpawn(env, {
        gamePath: process.cwd(),
        resourcePath: process.cwd(),
        javaPath: '/bin/echo',
      })

      const child = await spawn('/bin/echo', ['xmcl-sandbox-ok'], { cwd: process.cwd() })
      const stdoutChunks: Buffer[] = []
      child.stdout?.on('data', (chunk: Buffer) => stdoutChunks.push(chunk))

      const exitCode = await new Promise<number | null>((resolve, reject) => {
        child.once('error', reject)
        child.once('exit', (code) => resolve(code))
      })

      expect(typeof child.pid).toBe('number')
      expect(exitCode).toBe(0)
      const out = Buffer.concat(stdoutChunks).toString('utf8').trim()
      expect(out).toContain('-Djava.io.tmpdir=')
      expect(out).toContain('xmcl-sandbox-ok')
    },
    60_000,
  )
})

describe('sandbox launch runner helpers', () => {
  const meta = {
    gamePath: '/game',
    resourcePath: '/res',
    javaPath: '/java/bin/java',
    readOnlyPaths: ['/java'],
    extraEnvironment: { MOD: '1' },
    useLinuxGameEnvironment: true,
  }

  it('round-trips the runner metadata', () => {
    expect(decodeSandboxRunnerMeta(encodeSandboxRunnerMeta(meta))).toEqual(meta)
  })

  it('builds the electron app entry prefix only for dev', () => {
    expect(getSandboxRunnerPrefixArgs('/electron', '/app.js', true)).toEqual([
      '/electron',
      '/app.js',
      '--xmcl-sandbox-launch-runner',
    ])
    expect(getSandboxRunnerPrefixArgs('/xmcl', undefined, false)).toEqual([
      '/xmcl',
      '--xmcl-sandbox-launch-runner',
    ])
  })

  it('wraps the sandbox runner with the prepend command', () => {
    const createProcess = vi.fn((..._args: any[]) => ({ pid: 1 }) as any)
    const run = createSandboxRunnerSpawn(
      meta,
      2,
      createProcess as any,
      ['/electron', '--xmcl-sandbox-launch-runner'],
    )
    run('gamemoderun', ['mangohud', '/java/bin/java', '-Xmx1G'], {
      env: { PATH: '/bin' },
      cwd: '/game',
    })

    expect(createProcess).toHaveBeenCalledWith(
      'gamemoderun',
      ['mangohud', '/electron', '--xmcl-sandbox-launch-runner', '/java/bin/java', '-Xmx1G'],
      expect.objectContaining({ shell: false, cwd: '/game' }),
    )
    const options = createProcess.mock.calls[0]![2] as any as { env: Record<string, string> }
    const decoded = decodeSandboxRunnerMeta(options.env[SANDBOX_LAUNCH_META_ENV])
    expect(decoded).toEqual(meta)
  })

  it('inserts the runner right after a single prepend command', () => {
    const createProcess = vi.fn((..._args: any[]) => ({ pid: 1 }) as any)
    const run = createSandboxRunnerSpawn(
      meta,
      1,
      createProcess as any,
      ['/electron', '--xmcl-sandbox-launch-runner'],
    )
    run('gamemoderun', ['/java/bin/java', '-Xmx1G'], { env: {} })

    expect(createProcess.mock.calls[0]![1]).toEqual([
      '/electron',
      '--xmcl-sandbox-launch-runner',
      '/java/bin/java',
      '-Xmx1G',
    ])
  })

  it('can run a prepend command as the sandboxed executable and inject java tmpdir after java', async () => {
    const { child } = createMockNativeChild()
    const spawn = vi.fn(async (_cmd: SandboxCommandOptions) => child)
    const run = createSandboxSpawn({ spawn }, {
      gamePath: '/game',
      resourcePath: '/res',
      javaPath: '/java/bin/java',
      isJvm: false,
      javaArgIndex: 1,
    })
    await run('gamemoderun', ['mangohud', '/java/bin/java', '-Xmx1G'], { env: {} })
    const [cmd] = spawn.mock.calls[0]!
    expect(cmd.executable).toBe('gamemoderun')
    expect(cmd.isJvm).toBe(false)
    expect(cmd.args).toEqual([
      'mangohud',
      '/java/bin/java',
      `-Djava.io.tmpdir=${join('/game', '.sandbox-tmp')}`,
      '-Xmx1G',
    ])
  })

  it('passes dieWithParent to the native sandbox spawn when requested', async () => {
    const { child } = createMockNativeChild()
    const spawn = vi.fn(async (_cmd: SandboxCommandOptions) => child)
    const run = createSandboxSpawn({ spawn }, {
      gamePath: '/game',
      resourcePath: '/res',
      javaPath: '/java',
      dieWithParent: true,
    })
    await run('/java', [], { env: {} })
    expect(spawn.mock.calls[0]![0].dieWithParent).toBe(true)
  })
})
