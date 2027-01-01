import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createSandboxSpawn,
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
    vi.stubEnv('XDG_CONFIG_HOME', undefined)
    vi.stubEnv('MANGOHUD_CONFIGFILE', undefined)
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
      ...(process.platform === 'linux' ? { HOME: '/xmcl-sandbox-test-home' } : {}),
    })
    expect(capturedCmd!.extraEnvironment).not.toHaveProperty('SECRET_HOST_TOKEN')
    expect(capturedCmd!.extraEnvironment).not.toHaveProperty('AWS_SECRET_ACCESS_KEY')
    expect(capturedCmd!.passthroughEnvironment).not.toContain('HOME')
  })

  it('adds only the default config, and only to Linux read-only paths', async () => {
    const home = realpathSync(mkdtempSync(join(tmpdir(), 'xmcl-mangohud-')))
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

      expect(capturedCmd!.readOnlyPaths).toEqual(['/data/xmcl', '/jre', ...(process.platform === 'linux' ? [config] : [])])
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
      INSIDE_MODRINTH_SANDBOX: '1', ...(process.platform === 'linux' ? { HOME: '/xmcl-sandbox-test-home' } : {}), DISPLAY: ':1', XAUTHORITY: '/run/user/1000/xauth',
    })
  })

  it('returns undefined for unsupported architecture in resolveSandboxBinary', async () => {
    await expect(resolveSandboxBinary('win32', 'ia32')).resolves.toBeUndefined()
  })

  it.runIf(process.platform === 'linux' && process.env.XMCL_SANDBOX_E2E === '1')(
    'reads the default config, but cannot write it or read its sibling in a real Linux sandbox',
    async () => {
      const binary = await resolveSandboxBinary(process.platform, process.arch)
      if (!binary) throw new Error('Unsupported sandbox test architecture')
      const root = realpathSync(mkdtempSync(join(tmpdir(), 'xmcl-hud-native-')))
      try {
        const home = join(root, 'home')
        const configDir = join(home, '.config', 'MangoHud')
        const gamePath = join(root, 'game')
        mkdirSync(configDir, { recursive: true })
        mkdirSync(gamePath)
        writeFileSync(join(configDir, 'MangoHud.conf'), 'fps=1\n')
        writeFileSync(join(configDir, 'sibling.conf'), 'private fixture\n')
        vi.stubEnv('HOME', home)
        // Exercise the same native backend used by the launcher, with fixture paths only.
        const mod = require(binary) as import('./sandbox').SandboxNapiModule
        const nativeEnv = await mod.JsSandboxEnv.create()
        const probe = [
          'test "$HOME" = "$EXPECTED_HOME" || exit 10',
          'file="$HOME/.config/MangoHud/MangoHud.conf"',
          'read -r value < "$file" && test "$value" = "fps=1" || exit 11',
          'if ( : >> "$file" ) 2>/dev/null; then exit 12; fi',
          'if ( : < "$HOME/.config/MangoHud/sibling.conf" ) 2>/dev/null; then exit 13; fi',
          'exit 0',
        ].join('\n')
        const run = createSandboxSpawn(nativeEnv, {
          gamePath, resourcePath: gamePath, javaPath: '/bin/true',
          prepend: ['/bin/sh', '-c', probe, 'hud-test'], extraEnvironment: { EXPECTED_HOME: home },
        })
        const child = await run('/bin/true')
        child.stdout?.resume()
        child.stderr?.resume()
        const code = child.exitCode ?? await new Promise<number | null>((ok, fail) => {
          child.once('error', fail)
          child.once('exit', ok)
        })
        expect(code).toBe(0)
      } finally { rmSync(root, { recursive: true, force: true }) }
    },
    60_000,
  )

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
