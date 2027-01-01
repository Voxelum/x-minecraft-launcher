import { afterEach, expect, test, vi } from 'vitest'
import { pluginSandbox } from './pluginSandbox'

const h = vi.hoisted(() => ({ mod: vi.fn(), spawn: vi.fn(), register: vi.fn() }))
vi.mock('~/launch/sandboxPolicy', () => ({ registerSandboxProvider: h.register }))
vi.mock('./utils/sandbox', () => ({ getSandboxModule: h.mod, createSandboxSpawn: h.spawn }))
afterEach(() => vi.resetAllMocks())

async function setup() {
  await pluginSandbox({ platform: { os: 'linux' }, getLogger: () => ({ warn: vi.fn() }) } as any, {} as any)
  return h.register.mock.calls[0]![1]
}
test('module and prepend limitations are explicit; neither creates a raw spawn', async () => {
  const inspect = await setup()
  await expect(inspect({})).resolves.toBe('module-missing')
  await expect(inspect({ prependCommand: 'tool --option' })).resolves.toBe('unsupported-launch')
  expect(h.spawn).not.toHaveBeenCalled()
})
test('preserves the original direct Java sandbox and retries transient native initialization failures', async () => {
  const create = vi.fn().mockRejectedValueOnce(Error('unavailable')).mockResolvedValue({ native: true })
  h.mod.mockReturnValue({ JsSandboxEnv: { create } })
  const inspect = await setup()
  await expect(inspect({})).resolves.toBe('init-failed')
  const apply = await inspect({ env: { TEST: '1' } })
  const ops = { javaPath: '/jdk/bin/java', gamePath: '/game', resourcePath: '/data', spawn: undefined }
  const sandboxed = vi.fn()
  h.spawn.mockReturnValue(sandboxed)
  apply(ops)
  expect(ops.spawn).toBe(sandboxed)
  expect(h.spawn).toHaveBeenCalledWith({ native: true }, { gamePath: '/game', resourcePath: '/data', javaPath: '/jdk/bin/java', readOnlyPaths: ['/jdk'], extraEnvironment: { TEST: '1' }, useLinuxGameEnvironment: true })
})
