import { afterEach, expect, test, vi } from 'vitest'
import type { LaunchOptions } from '@xmcl/runtime-api'
import { kSettings } from '~/settings'
import { pluginSandbox } from './pluginSandbox'

const h = vi.hoisted(() => ({
  module: { JsSandboxEnv: {} } as any,
  env: { spawn: vi.fn() } as any,
  envError: undefined as Error | undefined,
  sandboxSpawn: vi.fn(() => 'sandbox-spawn' as any),
  runnerSpawn: vi.fn(() => 'runner-spawn' as any),
  warnings: [] as string[],
}))

vi.mock('~/launch', () => ({ LaunchService: Symbol('launch') }))
vi.mock('~/settings', () => ({ kSettings: Symbol('settings') }))
vi.mock('@xmcl/runtime-api', () => {
  class LaunchException extends Error {
    exception: any
    constructor(exception: any, message: string) {
      super(message)
      this.exception = exception
    }
  }
  return { LaunchException }
})
vi.mock('./utils/sandbox', () => ({
  getSandboxModule: () => h.module,
  createSandboxEnv: async () => {
    if (h.envError) throw h.envError
    return h.env
  },
  createSandboxSpawn: h.sandboxSpawn,
  createSandboxRunnerSpawn: h.runnerSpawn,
}))

afterEach(() => {
  vi.clearAllMocks()
  h.warnings.length = 0
  h.envError = undefined
})

async function setup(options: { enableSandbox?: boolean; module?: boolean; envFails?: boolean } = {}) {
  const { enableSandbox = true, module = true, envFails = false } = options
  h.module = module ? { JsSandboxEnv: {} } : undefined
  h.envError = envFails ? new Error('bwrap missing') : undefined
  const middlewares: any[] = []
  const support: any[] = []
  const launchService = {
    registerMiddleware: (m: any) => middlewares.push(m),
    registerSandboxSupport: (fn: any) => support.push(fn),
  }
  const app = {
    platform: { os: 'linux' },
    getLogger: () => ({ log: vi.fn(), warn: (msg: unknown) => h.warnings.push(String(msg)) }),
    registry: {
      get: async (key: symbol) => key === kSettings ? { enableSandbox } : launchService,
    },
  }
  await pluginSandbox(app as any, {} as any)
  // The plugin registers through `registry.get(LaunchService).then(...)`.
  await new Promise((resolve) => setTimeout(resolve, 0))
  return { middlewares, support }
}

function createInput(overrides: Partial<LaunchOptions> = {}): LaunchOptions {
  return {
    version: '1.20.1',
    gameDirectory: '/game',
    user: {} as any,
    java: '/java/bin/java',
    prependCommand: '',
    ...overrides,
  } as LaunchOptions
}

function createPayload(options: { prepend?: string[]; shell?: boolean; side?: 'client' | 'server' } = {}) {
  const { prepend, shell = false, side = 'client' } = options
  return {
    side,
    options: {
      gamePath: '/game',
      resourcePath: '/res',
      javaPath: '/java/bin/java',
      prependCommand: prepend,
      extraExecOption: { shell },
    },
  } as any
}

test('returns available when the sandbox setting is disabled and leaves launches untouched', async () => {
  const { middlewares, support } = await setup({ enableSandbox: false })
  await expect(support[0](createInput({ prependCommand: 'gamemoderun' }))).resolves.toEqual({ available: true })
  const payload = createPayload({ prepend: ['gamemoderun'], shell: true })
  await middlewares[0].onBeforeLaunch(createInput({ prependCommand: 'gamemoderun' }), payload, {})
  expect(payload.options.spawn).toBeUndefined()
  expect(h.sandboxSpawn).not.toHaveBeenCalled()
  expect(h.runnerSpawn).not.toHaveBeenCalled()
})

test('reports module-missing and refuses a silent unsandboxed launch without confirmation', async () => {
  const { middlewares, support } = await setup({ module: false })
  await expect(support[0](createInput())).resolves.toEqual({ available: false, reason: 'module-missing' })
  await expect(middlewares[0].onBeforeLaunch(createInput(), createPayload(), {})).rejects.toMatchObject({
    exception: { type: 'launchSandboxUnavailable', reason: 'module-missing' },
  })

  const payload = createPayload()
  await middlewares[0].onBeforeLaunch(createInput({ allowUnsandboxed: true }), payload, {})
  expect(payload.options.spawn).toBeUndefined()
  expect(payload.options.extraExecOption.shell).toBe(false)
})

test('reports init-failed when creating the sandbox environment throws', async () => {
  const { support } = await setup({ envFails: true })
  await expect(support[0](createInput())).resolves.toEqual({ available: false, reason: 'init-failed' })
})

test('runs the java process directly inside the sandbox without a prepend command', async () => {
  const { middlewares } = await setup()
  const payload = createPayload()
  await middlewares[0].onBeforeLaunch(createInput(), payload, {})

  expect(h.sandboxSpawn).toHaveBeenCalledWith(h.env, expect.objectContaining({
    gamePath: '/game',
    resourcePath: '/res',
    javaPath: '/java/bin/java',
    readOnlyPaths: ['/java'],
  }))
  expect(payload.options.spawn).toBe('sandbox-spawn')
  expect(payload.options.extraExecOption.shell).toBe(false)
})

test('runs an instance-level prepend command inside the sandbox', async () => {
  const { middlewares } = await setup()
  const payload = createPayload({ prepend: ['gamemoderun', 'mangohud'], shell: true })
  await middlewares[0].onBeforeLaunch(
    createInput({ prependCommand: 'gamemoderun mangohud', prependCommandSource: 'instance' }),
    payload,
    {},
  )

  expect(h.sandboxSpawn).toHaveBeenCalledWith(h.env, expect.objectContaining({
    gamePath: '/game',
    javaPath: '/java/bin/java',
    isJvm: false,
    javaArgIndex: 1,
  }))
  expect(h.runnerSpawn).not.toHaveBeenCalled()
  expect(payload.options.spawn).toBe('sandbox-spawn')
  expect(payload.options.extraExecOption.shell).toBe(false)
})

test('defaults an unknown prepend source to inside the sandbox', async () => {
  const { middlewares } = await setup()
  const payload = createPayload({ prepend: ['gamemoderun'], shell: true })
  await middlewares[0].onBeforeLaunch(createInput({ prependCommand: 'gamemoderun' }), payload, {})

  expect(h.sandboxSpawn).toHaveBeenCalled()
  expect(h.runnerSpawn).not.toHaveBeenCalled()
})

test('runs a settings-level prepend command outside the sandbox with the runner', async () => {
  const { middlewares } = await setup()
  const payload = createPayload({ prepend: ['gamemoderun', 'mangohud'], shell: true })
  await middlewares[0].onBeforeLaunch(
    createInput({ prependCommand: 'gamemoderun mangohud', prependCommandSource: 'settings' }),
    payload,
    {},
  )

  expect(h.runnerSpawn).toHaveBeenCalledWith(expect.objectContaining({
    gamePath: '/game',
    resourcePath: '/res',
    javaPath: '/java/bin/java',
    readOnlyPaths: ['/java'],
  }), 2)
  expect(h.sandboxSpawn).not.toHaveBeenCalled()
  expect(payload.options.spawn).toBe('runner-spawn')
  expect(payload.options.extraExecOption.shell).toBe(false)
})

test('ignores server launches', async () => {
  const { middlewares } = await setup()
  const payload = createPayload({ side: 'server' })
  await middlewares[0].onBeforeLaunch(createInput(), payload, {})
  expect(h.sandboxSpawn).not.toHaveBeenCalled()
  expect(h.runnerSpawn).not.toHaveBeenCalled()
})
