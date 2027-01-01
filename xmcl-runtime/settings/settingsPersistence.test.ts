import type { AppManifest } from '@xmcl/runtime-api'
import { mkdtemp, open, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { LauncherApp } from '~/app'
import { ServiceStateManager } from '~/service'
import { kSettings } from './settings'
import { pluginSettings } from './pluginSettings'

vi.mock('~/service', () => import('../service/ServiceStateManager'))

let dir: string
let file: string
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'xmcl-settings-'))
  file = join(dir, 'setting.json')
})
afterEach(async () => { await rm(dir, { recursive: true, force: true }) })

async function start(locale = 'en-US') {
  const registry = new Map<unknown, unknown>()
  const disposers: (() => void | Promise<void>)[] = []
  const app = {
    appDataPath: dir,
    getLogger: () => ({ error: vi.fn(), warn: vi.fn() }),
    host: { getLocale: () => locale },
    controller: { handle: vi.fn() },
    registryDisposer: (f: () => void) => disposers.push(f),
    registry: {
      get: async (key: unknown) => registry.get(key),
      register: (key: unknown, value: unknown) => registry.set(key, value),
    },
  } as unknown as LauncherApp
  registry.set(ServiceStateManager, new ServiceStateManager(app))
  await pluginSettings(app, {} as AppManifest)
  return {
    state: await app.registry.get(kSettings),
    quit: () => Promise.all(disposers.map(dispose => dispose())),
  }
}

test.each(['zh-CN', 'en-IN'])('keeps %s across immediate orderly quit and a different host locale', async locale => {
  const first = await start()
  first.state.localeSet(locale)
  await first.quit()
  const next = await start('ru')
  expect(next.state.locale).toBe(locale)
  await next.quit()
})

test('a stale session saving an unrelated change preserves newer on-disk preferences', async () => {
  await writeFile(file, JSON.stringify({ locale: 'en', maxSockets: 8 }))
  const stale = await start()
  await writeFile(file, JSON.stringify({ locale: 'zh-CN', maxSockets: 57 }))
  stale.state.themeSet('light')
  await stale.quit()
  expect(JSON.parse(await readFile(file, 'utf8'))).toMatchObject({ locale: 'zh-CN', maxSockets: 57, theme: 'light' })
})

test('a startup read failure does not allow defaults to replace an unreadable file', async () => {
  await writeFile(file, '{')
  const app = await start()
  expect(app.state.locale).toBe('en')
  app.state.themeSet('light')
  await expect(app.quit()).rejects.toThrow()
  expect(await readFile(file, 'utf8')).toBe('{')
})

test('a reader with the previous file open never sees it truncated or overwritten in place', async () => {
  const original = JSON.stringify({ locale: 'zh-CN' })
  await writeFile(file, original)
  const reader = await open(file, 'r')
  try {
    const app = await start()
    app.state.localeSet('ru')
    await app.quit()
    expect(await reader.readFile('utf8')).toBe(original)
    expect(JSON.parse(await readFile(file, 'utf8')).locale).toBe('ru')
  } finally {
    await reader.close()
  }
})
