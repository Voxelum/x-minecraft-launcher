import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, expect, test, vi } from 'vitest'
import { pluginSandbox, resolvePrependExecutable } from './pluginSandbox'

const h = vi.hoisted(() => ({
  mod: { JsSandboxEnv: {} } as any,
  env: { spawn: vi.fn() } as any,
  initError: undefined as Error | undefined,
  createEnv: vi.fn(),
  spawn: vi.fn(),
  runner: vi.fn(),
  register: vi.fn(),
  warnings: [] as string[],
}))

vi.mock('~/launch/sandboxPolicy', () => ({ registerSandboxProvider: h.register }))
vi.mock('./utils/sandbox', () => ({
  getSandboxModule: () => h.mod,
  createSandboxEnv: h.createEnv,
  createSandboxSpawn: h.spawn,
  createSandboxRunnerSpawn: h.runner,
}))

afterEach(() => {
  vi.clearAllMocks()
  h.initError = undefined
  h.mod = { JsSandboxEnv: {} }
  h.warnings.length = 0
})

async function setup(options: { module?: boolean } = {}) {
  h.mod = options.module === false ? undefined : { JsSandboxEnv: {} }
  h.createEnv.mockImplementation(async () => {
    if (h.initError) throw h.initError
    return h.env
  })
  h.spawn.mockReturnValue('sandbox-spawn')
  h.runner.mockReturnValue('runner-spawn')
  await pluginSandbox({
    platform: { os: 'linux' },
    getLogger: () => ({ warn: (msg: unknown) => h.warnings.push(String(msg)) }),
  } as any, {} as any)
  return h.register.mock.calls[0]![1] as (input: any) => Promise<any>
}

function createOps() {
  return {
    gamePath: '/game',
    resourcePath: '/res',
    javaPath: '/jdk/bin/java',
    extraExecOption: { shell: true },
    spawn: undefined,
  } as any
}

test('module and init failures are reported before any spawn', async () => {
  const inspectMissing = await setup({ module: false })
  await expect(inspectMissing({})).resolves.toBe('module-missing')
  await expect(inspectMissing({ prependCommand: 'gamemoderun mangohud' })).resolves.toBe('module-missing')
  expect(h.createEnv).not.toHaveBeenCalled()

  const inspect = await setup()
  h.initError = new Error('unavailable')
  await expect(inspect({})).resolves.toBe('init-failed')
  h.initError = undefined
  await expect(inspect({ prependCommand: 'gamemoderun mangohud' })).resolves.toEqual(expect.any(Function))
  expect(h.createEnv).toHaveBeenCalledTimes(2)
})

test('preserves the original direct Java sandbox', async () => {
  const inspect = await setup()
  const apply = await inspect({ env: { TEST: '1' } })
  const ops = createOps()
  ops.extraExecOption = { shell: false }
  ops.prependCommand = []

  await apply(ops)

  expect(ops.spawn).toBe('sandbox-spawn')
  expect(h.spawn).toHaveBeenCalledWith(h.env, {
    gamePath: '/game',
    resourcePath: '/res',
    javaPath: '/jdk/bin/java',
    readOnlyPaths: ['/jdk'],
    extraEnvironment: { TEST: '1' },
    useLinuxGameEnvironment: true,
  })
  expect(h.runner).not.toHaveBeenCalled()
})

test('runs an instance-level prepend command inside the sandbox', async () => {
  const inspect = await setup()
  const apply = await inspect({
    prependCommand: 'gamemoderun mangohud',
    prependCommandSource: 'instance',
  })
  const ops = createOps()

  await apply(ops)

  expect(ops.extraExecOption.shell).toBe(false)
  expect(ops.spawn).toBe('sandbox-spawn')
  expect(h.spawn).toHaveBeenCalledWith(h.env, expect.objectContaining({
    gamePath: '/game',
    resourcePath: '/res',
    javaPath: '/jdk/bin/java',
    readOnlyPaths: ['/jdk'],
    isJvm: false,
    javaArgIndex: 1,
  }))
  expect(h.runner).not.toHaveBeenCalled()
})

test.skipIf(process.platform === 'win32')('resolves a bare instance prepend executable against the effective PATH', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'xmcl-prepend-'))
  const executable = join(dir, 'tool')
  writeFileSync(executable, '#!/bin/sh\n')
  chmodSync(executable, 0o755)
  try {
    expect(resolvePrependExecutable('tool', { PATH: dir }, '/game')).toBe(executable)
    expect(resolvePrependExecutable('./tool', { PATH: '' }, dir)).toBe(executable)
    expect(resolvePrependExecutable('missing', { PATH: dir }, '/game')).toBeUndefined()

    const inspect = await setup()
    const apply = await inspect({ prependCommand: 'tool -n 5', prependCommandSource: 'instance' })
    const ops = createOps()
    ops.prependCommand = ['tool', '-n', '5']
    ops.extraExecOption = { shell: true, env: { PATH: dir } }

    await apply(ops)

    expect(ops.prependCommand).toEqual([executable, '-n', '5'])
    expect(h.spawn).toHaveBeenCalledWith(h.env, expect.objectContaining({
      isJvm: false,
      javaArgIndex: 2,
    }))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('defaults an unknown prepend source to inside the sandbox', async () => {
  const inspect = await setup()
  const apply = await inspect({ prependCommand: 'gamemoderun' })
  const ops = createOps()

  await apply(ops)

  expect(ops.extraExecOption.shell).toBe(false)
  expect(h.spawn).toHaveBeenCalledWith(h.env, expect.objectContaining({
    isJvm: false,
    javaArgIndex: 0,
  }))
  expect(h.runner).not.toHaveBeenCalled()
})

test('runs a settings-level prepend command outside the sandbox with the runner', async () => {
  const inspect = await setup()
  const apply = await inspect({
    prependCommand: 'gamemoderun mangohud',
    prependCommandSource: 'settings',
    env: { TEST: '1' },
  })
  const ops = createOps()

  await apply(ops)

  expect(ops.extraExecOption.shell).toBe(false)
  expect(ops.spawn).toBe('runner-spawn')
  expect(h.runner).toHaveBeenCalledWith({
    gamePath: '/game',
    resourcePath: '/res',
    javaPath: '/jdk/bin/java',
    readOnlyPaths: ['/jdk'],
    extraEnvironment: { TEST: '1' },
    useLinuxGameEnvironment: true,
  }, 2)
  expect(h.spawn).not.toHaveBeenCalled()
})

test('keeps commands that need shell parsing on the fallback path', async () => {
  const inspect = await setup()
  await expect(inspect({ prependCommand: 'tool a | b' })).resolves.toBe('unsupported-launch')
  await expect(inspect({ prependCommand: 'tool $(echo hi)' })).resolves.toBe('unsupported-launch')
  await expect(inspect({ prependCommand: 'tool "unterminated' })).resolves.toBe('unsupported-launch')
  expect(h.createEnv).not.toHaveBeenCalled()
  expect(h.spawn).not.toHaveBeenCalled()
  expect(h.runner).not.toHaveBeenCalled()
})

test.skipIf(process.platform !== 'win32')('treats batch prepend scripts as unsupported', async () => {
  const inspect = await setup()
  await expect(inspect({ prependCommand: 'tool.cmd --flag' })).resolves.toBe('unsupported-launch')
  await expect(inspect({ prependCommand: 'tool.bat' })).resolves.toBe('unsupported-launch')
})
