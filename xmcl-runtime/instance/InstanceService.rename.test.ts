import { Instance } from '@xmcl/instance'
import { InstanceState } from '@xmcl/runtime-api'
import { ensureDir, mkdtemp, pathExists, realpath, rm } from 'fs-extra'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('~/app', () => ({
  Inject: () => () => { },
  LauncherAppKey: Symbol('LauncherAppKey'),
  PathResolver: class { },
  kGameDataPath: Symbol('kGameDataPath'),
}))

vi.mock('~/infra', () => ({
  ImageStorage: class { },
  Tasks: class { },
  kTasks: Symbol('kTasks'),
}))

vi.mock('~/install', () => ({
  VersionMetadataService: class { },
}))

const { InstanceService } = await import('./InstanceService')

function createInstance(path: string, name: string): Instance {
  return {
    name,
    author: '',
    description: '',
    version: '',
    edition: 'java',
    runtime: {
      minecraft: '1.20.1',
      forge: '',
      fabricLoader: '',
      optifine: '',
      quiltLoader: '',
      neoForged: '',
      labyMod: '',
    },
    icon: '',
    url: '',
    fileApi: '',
    playtime: 0,
    lastPlayedDate: 0,
    creationDate: Date.now(),
    lastAccessDate: Date.now(),
    path,
  }
}

describe('InstanceService rename migration', () => {
  let appDataPath: string
  let instancePath: string

  beforeEach(async () => {
    appDataPath = await realpath(await mkdtemp(join(tmpdir(), 'xmcl-instance-rename-')))
    instancePath = join(appDataPath, 'instances', 'test')
    await ensureDir(instancePath)
  })

  afterEach(async () => {
    await rm(appDataPath, { recursive: true, force: true })
  })

  function createService(state: InstanceState, fetch = vi.fn()) {
    const logger = { log: vi.fn(), warn: vi.fn(), error: vi.fn() }
    const app = {
      appDataPath,
      registryDisposer: vi.fn(),
      minecraftDataPath: appDataPath,
      getLogger: () => logger,
      controller: { broadcast: vi.fn() },
      mutex: { of: vi.fn() },
      fetch,
    }
    const store = { registerStatic: () => state }
    return new InstanceService(
      app as any,
      store as any,
      {} as any,
      (...paths: string[]) => join(appDataPath, ...paths),
      {} as any,
      {} as any,
    )
  }

  test('renaming a managed instance moves its folder immediately', async () => {
    const state = new InstanceState() as InstanceState & { subscribe: ReturnType<typeof vi.fn> }
    state.subscribe = vi.fn()
    state.instanceAdd(createInstance(instancePath, 'Test'))
    const service = createService(state)

    await service.editInstance({ instancePath, name: 'Renamed' })

    const newPath = join(appDataPath, 'instances', 'Renamed')
    expect(await pathExists(newPath)).toBe(true)
    expect(await pathExists(instancePath)).toBe(false)
    expect(state.all[newPath]).toBeTruthy()
    expect(state.all[newPath].name).toBe('Renamed')
    expect(state.all[instancePath]).toBeUndefined()
  })

  test('refuses to rename onto an existing instance and keeps the folder', async () => {
    const otherPath = join(appDataPath, 'instances', 'Renamed')
    await ensureDir(otherPath)
    const state = new InstanceState() as InstanceState & { subscribe: ReturnType<typeof vi.fn> }
    state.subscribe = vi.fn()
    state.instanceAdd(createInstance(instancePath, 'Test'))
    state.instanceAdd(createInstance(otherPath, 'Other'))
    const service = createService(state)

    await service.editInstance({ instancePath, name: 'Renamed' })

    expect(state.all[instancePath]).toBeTruthy()
    expect(state.all[instancePath].name).toBe('Test')
    expect(await pathExists(instancePath)).toBe(true)
    expect(await pathExists(otherPath)).toBe(true)
  })
})
