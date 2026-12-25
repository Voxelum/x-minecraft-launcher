import { afterEach, expect, test, vi } from 'vitest'
import type { ClientRunContext, LaunchMiddleware } from '~/launch'
import { pluginDiscreteGPULinux } from './pluginDiscreteGPULinux'
import { pluginLinuxDisplay } from './pluginLinuxDisplay'

vi.mock('~/launch', () => ({ LaunchService: Symbol('launch') }))
vi.mock('~/settings', () => ({ kSettings: Symbol('settings') }))
vi.mock('./discreteGPULinux', async (importOriginal) => ({
  ...await importOriginal<typeof import('./discreteGPULinux')>(),
  getLinuxGPUProperties: async () => [],
}))
const session = vi.hoisted(() => ({ output: '' }))
vi.mock('child_process', () => ({ execFile: vi.fn((_file, _args, _options, done) => done(null, session.output)) }))
vi.mock('fs', async (importOriginal) => ({
  ...await importOriginal<typeof import('fs')>(),
  existsSync: (path: string) => path === '/tmp/.X11-unix/X1' || path === '/run/user/1000/xauth',
  readdirSync: () => ['X1'],
}))

afterEach(() => {
  session.output = ''
  vi.unstubAllEnvs()
})

async function prepareClient(env: NodeJS.ProcessEnv) {
  const middleware: LaunchMiddleware[] = []
  const app = {
    platform: { os: 'linux' },
    getLogger: () => ({ log: vi.fn(), warn: vi.fn() }),
    host: { getGPUInfo: async () => ({ gpuDevice: [{ vendorId: 0x10de, deviceId: 1 }] }) },
    registry: { get: async () => ({
      registerMiddleware: (plugin: LaunchMiddleware) => middleware.push(plugin),
      enableDedicatedGPUOptimization: true,
    }) },
  }
  await pluginLinuxDisplay(app as never, {} as never)
  await pluginDiscreteGPULinux(app as never, {} as never)
  const payload = { side: 'client', options: { extraExecOption: { env, detached: true } } } as ClientRunContext
  for (const plugin of middleware) await plugin.onBeforeLaunch({} as never, payload, {})
  return payload.options.extraExecOption
}

test('keeps inherited session Wayland vars while merging NVIDIA offload env', async () => {
  // GTNH/lwjgl3ify regression (#1940): a game that already inherited DISPLAY
  // from the user's session must keep WAYLAND_DISPLAY/EGL_PLATFORM, otherwise
  // SDL3/EGL context creation fails on NVIDIA/Wayland setups.
  const env = {
    DISPLAY: ':0', WAYLAND_DISPLAY: 'wayland-0', EGL_PLATFORM: 'wayland',
    FLATPAK_ID: 'app.xmcl.voxelum', LD_LIBRARY_PATH: '/app/opt/xmcl:',
  }
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value)
  const options = await prepareClient({ ...env, __VK_LAYER_NV_optimus: 'custom' })
  expect(options).toMatchObject({ detached: true, env: {
    DISPLAY: ':0', WAYLAND_DISPLAY: 'wayland-0', EGL_PLATFORM: 'wayland',
    __NV_PRIME_RENDER_OFFLOAD: '1', __VK_LAYER_NV_optimus: 'custom',
  } })
  expect('LD_LIBRARY_PATH' in options!.env!).toBe(false)
  for (const key of ['WAYLAND_DISPLAY', 'EGL_PLATFORM', 'LD_LIBRARY_PATH'] as const) {
    expect(process.env[key]).toBe(env[key])
  }
})

test('Flatpak without X11 blocks by default but honors explicit native Wayland', async () => {
  const env = { FLATPAK_ID: 'app.xmcl.voxelum', WAYLAND_DISPLAY: 'wayland-0' }
  await expect(prepareClient(env)).rejects.toMatchObject({
    exception: { type: 'launchLinuxDisplayUnavailable', reason: 'sandbox-denied' },
  })
  const options = await prepareClient({ ...env, GLFW_PLATFORM: 'wayland', LD_LIBRARY_PATH: '/app/opt/xmcl:/lib' })
  expect(options?.env).toMatchObject({ ...env, GLFW_PLATFORM: 'wayland', LD_LIBRARY_PATH: '/lib' })
})

test('cleans the recovered X11 environment and retains Xauthority and unrelated libraries', async () => {
  session.output = 'DISPLAY=:1\nXAUTHORITY=/run/user/1000/xauth\nWAYLAND_DISPLAY=wayland-0'
  // The GPU plugin merges the host env; stripped variables must not come back.
  vi.stubEnv('WAYLAND_DISPLAY', 'wayland-0')
  vi.stubEnv('EGL_PLATFORM', 'wayland')
  const options = await prepareClient({
    EGL_PLATFORM: 'wayland', FLATPAK_ID: 'app.xmcl.voxelum', LD_LIBRARY_PATH: '/app/opt/xmcl/lib:/app/opt/xmcl-extra',
  })
  expect(options?.env).toMatchObject({ DISPLAY: ':1', XAUTHORITY: '/run/user/1000/xauth', LD_LIBRARY_PATH: '/app/opt/xmcl-extra' })
  expect(options?.env).not.toHaveProperty('WAYLAND_DISPLAY')
  expect(options?.env).not.toHaveProperty('EGL_PLATFORM')
})
