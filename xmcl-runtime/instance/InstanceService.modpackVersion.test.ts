import { Instance } from '@xmcl/instance'
import { InstanceState } from '@xmcl/runtime-api'
import { ensureDir, mkdtemp, pathExists, readJson, realpath, rm, writeJson } from 'fs-extra'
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

function createInstance(path: string, name: string, upstream?: unknown): Instance {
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
    ...(upstream ? { upstream: upstream as Instance['upstream'] } : {}),
  }
}

describe('InstanceService modpack version inheritance', () => {
  let appDataPath: string
  let clientPath: string
  let serverPath: string

  beforeEach(async () => {
    appDataPath = await realpath(await mkdtemp(join(tmpdir(), 'xmcl-instance-modpack-')))
    clientPath = join(appDataPath, 'instances', 'client')
    serverPath = join(appDataPath, 'server_instances', 'server')
    await ensureDir(clientPath)
    await ensureDir(serverPath)
  })

  afterEach(async () => {
    // The debounced instance.json writer can land between rmdir attempts;
    // retrying through the race keeps teardown deterministic.
    await rm(appDataPath, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })

  function createService(state: InstanceState) {
    const logger = { log: vi.fn(), warn: vi.fn(), error: vi.fn() }
    const app = {
      appDataPath,
      registryDisposer: vi.fn(),
      minecraftDataPath: appDataPath,
      getLogger: () => logger,
      controller: { broadcast: vi.fn() },
      mutex: { of: vi.fn() },
      fetch: vi.fn(),
    }
    const store = { registerStatic: () => state }
    const service = new InstanceService(
      app as any,
      store as any,
      {} as any,
      (...paths: string[]) => join(appDataPath, ...paths),
      {} as any,
      {} as any,
    )
    return { service, logger }
  }

  async function writeInstance(path: string, name: string, upstream: unknown, instanceType?: Instance['instanceType']) {
    await writeJson(join(path, 'instance.json'), {
      ...createInstance(path, name, upstream),
      ...(instanceType ? { instanceType } : {}),
    })
  }

  test('inherits the recorded version from a same-release client instance', async () => {
    const clientUpstream = { type: 'curseforge-modpack', modId: 309939, fileId: 2949164 }
    await writeInstance(clientPath, 'client', clientUpstream)
    await writeInstance(serverPath, 'server', clientUpstream, 'serverInstance')
    await writeJson(join(clientPath, 'modpack-metadata.json'), { version: 0, modpackVersion: '2.21' })

    const state = new InstanceState() as InstanceState & { subscribe: ReturnType<typeof vi.fn> }
    state.subscribe = vi.fn()
    const { service, logger } = createService(state)

    await service.getSharedInstancesState()

    const metadata = await readJson(join(serverPath, 'modpack-metadata.json'))
    expect(metadata.modpackVersion).toBe('2.21')
    expect(logger.log).toHaveBeenCalledWith(expect.stringContaining('Inherited modpack version 2.21'))
  })

  test('does not inherit across releases of the same project', async () => {
    // A server installed from an older release must keep showing its own
    // (or no) version, never a newer sibling's label.
    const clientUpstream = { type: 'curseforge-modpack', modId: 309939, fileId: 2949164 }
    await writeInstance(clientPath, 'client', clientUpstream)
    await writeInstance(serverPath, 'server', { type: 'curseforge-modpack', modId: 309939, fileId: 2929400 }, 'serverInstance')
    await writeJson(join(clientPath, 'modpack-metadata.json'), { version: 0, modpackVersion: '2.21' })

    const state = new InstanceState() as InstanceState & { subscribe: ReturnType<typeof vi.fn> }
    state.subscribe = vi.fn()
    const { service } = createService(state)

    await service.getSharedInstancesState()

    expect(await pathExists(join(serverPath, 'modpack-metadata.json'))).toBe(false)
  })

  test('leaves instances without a recorded same-origin version untouched', async () => {
    await writeInstance(clientPath, 'client', { type: 'curseforge-modpack', modId: 1, fileId: 2 })
    await writeInstance(serverPath, 'server', { type: 'curseforge-modpack', modId: 999, fileId: 3 }, 'serverInstance')

    const state = new InstanceState() as InstanceState & { subscribe: ReturnType<typeof vi.fn> }
    state.subscribe = vi.fn()
    const { service } = createService(state)

    await service.getSharedInstancesState()

    expect(await pathExists(join(serverPath, 'modpack-metadata.json'))).toBe(false)
  })

  test('never overwrites an already recorded version', async () => {
    await writeInstance(clientPath, 'client', { type: 'curseforge-modpack', modId: 42, fileId: 2 })
    await writeInstance(serverPath, 'server', { type: 'curseforge-modpack', modId: 42, fileId: 3 }, 'serverInstance')
    await writeJson(join(clientPath, 'modpack-metadata.json'), { version: 0, modpackVersion: '2.21' })
    await writeJson(join(serverPath, 'modpack-metadata.json'), { version: 0, modpackVersion: '9.9' })

    const state = new InstanceState() as InstanceState & { subscribe: ReturnType<typeof vi.fn> }
    state.subscribe = vi.fn()
    const { service } = createService(state)

    await service.getSharedInstancesState()

    const metadata = await readJson(join(serverPath, 'modpack-metadata.json'))
    expect(metadata.modpackVersion).toBe('9.9')
  })

  test('renames a recorded legacy-named instance once the bare name is free', async () => {
    const legacyPath = join(appDataPath, 'instances', 'Pack-1.0')
    await ensureDir(legacyPath)
    await writeInstance(legacyPath, 'Pack-1.0', undefined)
    await writeJson(join(legacyPath, 'modpack-metadata.json'), { version: 0, modpackVersion: '1.0' })

    const state = new InstanceState() as InstanceState & { subscribe: ReturnType<typeof vi.fn> }
    state.subscribe = vi.fn()
    const { service } = createService(state)

    await service.getSharedInstancesState()

    await vi.waitUntil(() => state.all[join(appDataPath, 'instances', 'Pack')]?.name === 'Pack')
    expect(await pathExists(legacyPath)).toBe(false)
  })

  test('keeps the legacy name while the bare name is occupied', async () => {
    const packPath = join(appDataPath, 'instances', 'Pack')
    await ensureDir(packPath)
    await writeInstance(packPath, 'Pack', undefined)
    const legacyPath = join(appDataPath, 'instances', 'Pack-1.0')
    await ensureDir(legacyPath)
    await writeInstance(legacyPath, 'Pack-1.0', undefined)
    await writeJson(join(legacyPath, 'modpack-metadata.json'), { version: 0, modpackVersion: '1.0' })

    const state = new InstanceState() as InstanceState & { subscribe: ReturnType<typeof vi.fn> }
    state.subscribe = vi.fn()
    const { service, logger } = createService(state)

    await service.getSharedInstancesState()

    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('blocked'))
    const stillLegacy = await readJson(join(legacyPath, 'instance.json'))
    expect(stillLegacy.name).toBe('Pack-1.0')
  })

  test('renames a legacy name whose embedded version no longer matches the recorded one', async () => {
    const legacyPath = join(appDataPath, 'instances', 'Pack-1.0')
    await ensureDir(legacyPath)
    await writeInstance(legacyPath, 'Pack-1.0', undefined)
    await writeJson(join(legacyPath, 'modpack-metadata.json'), { version: 0, modpackVersion: '2.0' })
    await writeJson(join(legacyPath, 'manifest.json'), { name: 'Pack', version: '2.0' })

    const state = new InstanceState() as InstanceState & { subscribe: ReturnType<typeof vi.fn> }
    state.subscribe = vi.fn()
    const { service } = createService(state)

    await service.getSharedInstancesState()

    await vi.waitUntil(() => state.all[join(appDataPath, 'instances', 'Pack')]?.name === 'Pack')
    expect(await pathExists(legacyPath)).toBe(false)
  })

  test('leaves the name alone when the manifest name does not prefix it', async () => {
    const legacyPath = join(appDataPath, 'instances', 'Pack-1.0')
    await ensureDir(legacyPath)
    await writeInstance(legacyPath, 'Pack-1.0', undefined)
    await writeJson(join(legacyPath, 'modpack-metadata.json'), { version: 0, modpackVersion: '2.0' })
    await writeJson(join(legacyPath, 'manifest.json'), { name: 'Other Pack', version: '2.0' })

    const state = new InstanceState() as InstanceState & { subscribe: ReturnType<typeof vi.fn> }
    state.subscribe = vi.fn()
    const { service } = createService(state)

    await service.getSharedInstancesState()

    expect(await pathExists(legacyPath)).toBe(true)
    const still = await readJson(join(legacyPath, 'instance.json'))
    expect(still.name).toBe('Pack-1.0')
  })

  test('normalizes a prerelease version embedded in the legacy name', async () => {
    const legacyPath = join(appDataPath, 'instances', 'Fabulously Optimized-15.0.0-beta.6')
    await ensureDir(legacyPath)
    await writeInstance(legacyPath, 'Fabulously Optimized-15.0.0-beta.6', undefined)
    await writeJson(join(legacyPath, 'modpack-metadata.json'), { version: 0, modpackVersion: '15.0.0' })
    await writeJson(join(legacyPath, 'modrinth.index.json'), { name: 'Fabulously Optimized', versionId: '15.0.0' })

    const state = new InstanceState() as InstanceState & { subscribe: ReturnType<typeof vi.fn> }
    state.subscribe = vi.fn()
    const { service } = createService(state)

    await service.getSharedInstancesState()

    await vi.waitUntil(() => state.all[join(appDataPath, 'instances', 'Fabulously Optimized')]?.name === 'Fabulously Optimized')
    expect(await pathExists(legacyPath)).toBe(false)
  })

  test('inherits on demand so a freshly installed server shows the suffix immediately', async () => {
    const upstream = { type: 'curseforge-modpack', modId: 309939, fileId: 2949164 }
    await writeInstance(clientPath, 'client', upstream)
    await writeInstance(serverPath, 'server', upstream, 'serverInstance')

    const state = new InstanceState() as InstanceState & { subscribe: ReturnType<typeof vi.fn> }
    state.subscribe = vi.fn()
    const { service, logger } = createService(state)

    // Recovery already ran while neither side carried a version.
    await service.getSharedInstancesState()
    // The client's version lands later (its own import/recovery finished);
    // the install-time call must pick it up without waiting for a restart.
    await writeJson(join(clientPath, 'modpack-metadata.json'), { version: 0, modpackVersion: '2.21' })

    await service.inheritModpackVersion(serverPath)

    const metadata = await service.getInstanceModpackMetadata(serverPath)
    expect(metadata?.modpackVersion).toBe('2.21')
    expect(logger.log).toHaveBeenCalledWith(expect.stringContaining('Inherited modpack version 2.21'))
  })

  test('never overwrites a recorded version when inheriting on demand', async () => {
    const upstream = { type: 'curseforge-modpack', modId: 309939, fileId: 2949164 }
    await writeInstance(clientPath, 'client', upstream)
    await writeInstance(serverPath, 'server', upstream, 'serverInstance')
    await writeJson(join(clientPath, 'modpack-metadata.json'), { version: 0, modpackVersion: '2.21' })
    await writeJson(join(serverPath, 'modpack-metadata.json'), { version: 0, modpackVersion: '1.0' })

    const state = new InstanceState() as InstanceState & { subscribe: ReturnType<typeof vi.fn> }
    state.subscribe = vi.fn()
    const { service } = createService(state)

    await service.getSharedInstancesState()
    await service.inheritModpackVersion(serverPath)

    const metadata = await service.getInstanceModpackMetadata(serverPath)
    expect(metadata?.modpackVersion).toBe('1.0')
  })
})
