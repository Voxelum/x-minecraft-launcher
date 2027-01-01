import { expect, test, vi } from 'vitest'
import ElectronLauncherApp from './ElectronLauncherApp'

const { primary, fallback } = vi.hoisted(() => ({ primary: vi.fn(), fallback: vi.fn() }))
vi.mock('electron', () => ({ shell: {}, app: { getPath: () => '/mock', commandLine: { hasSwitch: () => true } }, net: { fetch: primary } }))
vi.mock('undici', () => ({ fetch: fallback, FormData }))
vi.mock('@xmcl/runtime/app', () => ({ LauncherApp: class {} }))
vi.mock('@xmcl/runtime/constant', () => ({ LAUNCHER_NAME: 'test' }))
vi.mock('@xmcl/runtime/infra', () => ({ runWithExternalHttpTrace: (_url: unknown, _init: unknown, run: () => unknown) => run() }))
vi.mock('@xmcl/runtime-api', () => ({ NetworkException: class extends Error {}, NetworkErrorCode: { CONNECTION_RESET: 'reset', CONNECTION_CLOSED: 'closed' } }))
vi.mock('./ElectronSecretStorage', () => ({ ElectronSecretStorage: class {} }))
vi.mock('./ElectronSession', () => ({ ElectronSession: class {} }))
vi.mock('./constant', () => ({ IS_DEV: false }))
vi.mock('./defaultApp', () => ({ default: {} }))
vi.mock('./definedPlugins', () => ({ definedPlugins: [] }))
vi.mock('./ElectronController', () => ({}))
vi.mock('./utils/updater', () => ({}))
vi.mock('./utils/windowsUtils', () => ({ getWindowsUtils: vi.fn() }))

const url = 'https://example.invalid/stop'
test.each(['net::ERR_CONNECTION_RESET', 'net::ERR_CONNECTION_CLOSED', 'unknown'])('does not resend a bodyless DPoP mutation after %s', async (message) => {
  primary.mockReset().mockRejectedValue(new Error(message))
  fallback.mockReset().mockResolvedValue(new Response())
  const launcher = new ElectronLauncherApp()
  await expect(launcher.fetch(url, { method: 'post', headers: { DPoP: 'mock' } })).rejects.toThrow()
  await expect(launcher.fetch(new Request(url, { method: 'DELETE', headers: { dpop: 'mock' } }))).rejects.toThrow()
  await expect(launcher.fetch(url, { method: 'POST', headers: { 'Idempotency-Key': 'stop-s1-g3' } })).rejects.toThrow()
  expect(primary).toHaveBeenCalledTimes(3)
  expect(fallback).not.toHaveBeenCalled()
})

test('keeps safe DPoP reads and unrelated fallback', async () => {
  primary.mockReset().mockRejectedValue(new Error('net::ERR_CONNECTION_RESET'))
  const response = new Response()
  fallback.mockReset().mockResolvedValue(response)
  const launcher = new ElectronLauncherApp()
  await expect(launcher.fetch(url, { headers: [['DPoP', 'mock']] })).resolves.toBe(response)
  await expect(launcher.fetch(url, { method: 'POST' })).resolves.toBe(response)
  expect(fallback).toHaveBeenCalledTimes(2)
})
