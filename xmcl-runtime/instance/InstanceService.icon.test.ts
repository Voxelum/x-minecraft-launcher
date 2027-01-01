import { Instance } from '@xmcl/instance'
import { InstanceState } from '@xmcl/runtime-api'
import { ensureDir, mkdtemp, pathExists, readFile, readJson, realpath, rm, writeFile, writeJson } from 'fs-extra'
import filenamify from 'filenamify'
import { tmpdir } from 'os'
import { dirname, join } from 'path'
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

function createInstance(path: string): Instance {
  return {
    name: 'Test',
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

describe('InstanceService icon storage', () => {
  const animatedGif = Buffer.from(
    'R0lGODlhEAAQAIEAACR0zAAAAAAAAAAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQAMgAAACwAAAAAEAAQAAAIHQABCBxIsKDBgwgTKlzIsKHDhxAjSpxIsaLFgQEBACH5BAEyAAEALAAAAAAQABAAgeaiPAAAAAAAAAAAAAgdAAEIHEiwoMGDCBMqXMiwocOHECNKnEixosWBAQEAOw==',
    'base64',
  )
  let appDataPath: string
  let instancePath: string

  beforeEach(async () => {
    appDataPath = await realpath(await mkdtemp(join(tmpdir(), 'xmcl-instance-icon-')))
    instancePath = join(appDataPath, 'instances', 'test')
    await ensureDir(instancePath)
  })


  afterEach(async () => {
    // The debounced instance.json writer can land between rmdir attempts;
    // retrying through the race keeps teardown deterministic.
    await rm(appDataPath, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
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

  test('copies a shared launcher image into the instance folder when setting the icon', async () => {
    const imageHash = '0123456789abcdef0123456789abcdef01234567'
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
    await ensureDir(join(appDataPath, 'resource-images'))
    await writeFile(join(appDataPath, 'resource-images', imageHash), png)

    const state = new InstanceState() as InstanceState & { subscribe: ReturnType<typeof vi.fn> }
    state.subscribe = vi.fn()
    state.instanceAdd(createInstance(instancePath))
    const service = createService(state)

    await service.editInstance({
      instancePath,
      icon: `http://launcher/image/${imageHash}`,
    })

    expect(state.all[instancePath].icon).toBe(`http://launcher/media?path=${join(instancePath, 'icon.png')}`)
    expect(await pathExists(join(instancePath, 'icon.png'))).toBe(true)
  })

  test('copies an encoded external media icon into a newly created instance', async () => {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
    const source = join(appDataPath, 'Prism icons', 'custom #1.png')
    await ensureDir(join(appDataPath, 'Prism icons'))
    await writeFile(source, png)
    const state = new InstanceState() as InstanceState & { subscribe: ReturnType<typeof vi.fn> }
    state.subscribe = vi.fn()
    const service = createService(state)

    const path = await service.createInstance({
      name: 'Imported',
      runtime: { minecraft: '1.20.1' },
      icon: `http://launcher/media?path=${encodeURIComponent(source)}`,
    })

    expect((await readJson(join(path, 'instance.json'))).icon).toBe('icon.png')
    expect(await readFile(join(path, 'icon.png'))).toEqual(png)
    expect(state.all[path].icon).toBe(`http://launcher/media?path=${join(path, 'icon.png')}`)
  })

  test('downloads a remote image into the instance folder when setting the icon URL', async () => {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
    const state = new InstanceState() as InstanceState & { subscribe: ReturnType<typeof vi.fn> }
    state.subscribe = vi.fn()
    state.instanceAdd(createInstance(instancePath))
    const fetch = vi.fn().mockResolvedValue(new Response(png, {
      headers: { 'content-type': 'image/png' },
    }))
    const service = createService(state, fetch)

    await service.editInstance({
      instancePath,
      icon: 'https://example.com/icon.png',
    })

    expect(fetch).toHaveBeenCalledWith('https://example.com/icon.png')
    expect(state.all[instancePath].icon).toBe(`http://launcher/media?path=${join(instancePath, 'icon.png')}`)
    expect(await pathExists(join(instancePath, 'icon.png'))).toBe(true)
  })

  test('keeps a local GIF icon animated', async () => {
    const sourcePath = join(appDataPath, 'animated.gif')
    await writeFile(sourcePath, animatedGif)

    const state = new InstanceState() as InstanceState & { subscribe: ReturnType<typeof vi.fn> }
    state.subscribe = vi.fn()
    state.instanceAdd(createInstance(instancePath))
    const service = createService(state)

    await service.editInstance({
      instancePath,
      icon: `http://launcher/media?path=${sourcePath}`,
    })

    expect(state.all[instancePath].icon).toBe(`http://launcher/media?path=${join(instancePath, 'icon.gif')}`)
    expect(await pathExists(join(instancePath, 'icon.gif'))).toBe(true)
    expect(await readFile(join(instancePath, 'icon.gif'))).toEqual(animatedGif)
  })

  test('stores a remote GIF with its original format', async () => {
    const state = new InstanceState() as InstanceState & { subscribe: ReturnType<typeof vi.fn> }
    state.subscribe = vi.fn()
    state.instanceAdd(createInstance(instancePath))
    const fetch = vi.fn().mockResolvedValue(new Response(animatedGif, {
      headers: { 'content-type': 'image/gif' },
    }))
    const service = createService(state, fetch)

    await service.editInstance({
      instancePath,
      icon: 'https://example.com/icon.gif',
    })

    expect(state.all[instancePath].icon).toBe(`http://launcher/media?path=${join(instancePath, 'icon.gif')}`)
    expect(await pathExists(join(instancePath, 'icon.gif'))).toBe(true)
    expect(await readFile(join(instancePath, 'icon.gif'))).toEqual(animatedGif)
  })

  test('persists an animated remote thumbnail when creating a modpack instance', async () => {
    const state = new InstanceState() as InstanceState & { subscribe: ReturnType<typeof vi.fn> }
    state.subscribe = vi.fn()
    const icon = 'https://media.forgecdn.net/avatars/thumbnails/1735/273/256/256/icon_animated.gif'
    const fetch = vi.fn().mockResolvedValue(new Response(animatedGif, {
      headers: { 'content-type': 'image/gif', 'content-length': String(animatedGif.byteLength) },
    }))
    const service = createService(state, fetch)

    const path = await service.createInstance({
      name: 'GIF modpack',
      runtime: { minecraft: '1.20.1' },
      icon,
      upstream: { type: 'curseforge-modpack', modId: 385053, fileId: 8813051 },
    })

    expect(fetch).toHaveBeenCalledExactlyOnceWith(icon)
    expect(state.all[path].icon).toBe(`http://launcher/media?path=${join(path, 'icon.gif')}`)
    expect((await readJson(join(path, 'instance.json'))).icon).toBe('icon.gif')
    expect(await readFile(join(path, 'icon.gif'))).toEqual(animatedGif)
  })

  test('re-anchors the icon media URL when an instance is renamed', async () => {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
    await writeFile(join(instancePath, 'icon.png'), png)
    const state = new InstanceState() as InstanceState & { subscribe: ReturnType<typeof vi.fn> }
    state.subscribe = vi.fn()
    state.instanceAdd(createInstance(instancePath))
    state.all[instancePath].icon = `http://launcher/media?path=${join(instancePath, 'icon.png')}`
    const service = createService(state)
    const editSpy = vi.spyOn(state, 'instanceEdit')

    const newPath = join(dirname(instancePath), filenamify('Renamed Pack', { replacement: '_' }))
    await service.editInstance({
      instancePath,
      name: 'Renamed Pack',
    })

    expect(await pathExists(newPath)).toBe(true)
    expect(state.all[instancePath]).toBeUndefined()
    // The in-memory media URL follows the moved folder...
    expect(state.all[newPath].icon).toBe(`http://launcher/media?path=${join(newPath, 'icon.png')}`)
    // ...and the edit broadcast carries it so renderers drop the stale URL.
    expect(editSpy).toHaveBeenCalledWith(expect.objectContaining({
      path: newPath,
      icon: `http://launcher/media?path=${join(newPath, 'icon.png')}`,
    }))
  })

  test('re-anchors an in-memory serverIcon media URL when an instance is renamed', async () => {
    const state = new InstanceState() as InstanceState & { subscribe: ReturnType<typeof vi.fn> }
    state.subscribe = vi.fn()
    state.instanceAdd(createInstance(instancePath))
    // `createInstance` leaves the picker value as an absolute media URL in
    // memory until the next edit or restart.
    state.all[instancePath].serverConfig = {
      serverIcon: `http://launcher/media?path=${join(instancePath, 'server-icon.png')}`,
    } as any
    const service = createService(state)
    const editSpy = vi.spyOn(state, 'instanceEdit')

    const newPath = join(dirname(instancePath), filenamify('Renamed Server', { replacement: '_' }))
    await service.editInstance({ instancePath, name: 'Renamed Server' })

    expect(state.all[newPath].serverConfig?.serverIcon).toBe(`http://launcher/media?path=${join(newPath, 'server-icon.png')}`)
    expect(editSpy).toHaveBeenCalledWith(expect.objectContaining({
      path: newPath,
      serverConfig: expect.objectContaining({
        serverIcon: `http://launcher/media?path=${join(newPath, 'server-icon.png')}`,
      }),
    }))
  })

  test('keeps a relative serverIcon untouched when an instance is renamed', async () => {
    const state = new InstanceState() as InstanceState & { subscribe: ReturnType<typeof vi.fn> }
    state.subscribe = vi.fn()
    state.instanceAdd(createInstance(instancePath))
    state.all[instancePath].serverConfig = { serverIcon: 'server-icon.png' } as any
    const service = createService(state)

    const newPath = join(dirname(instancePath), filenamify('Renamed Server', { replacement: '_' }))
    await service.editInstance({ instancePath, name: 'Renamed Server' })

    // Relative values are rename-safe and must keep their on-disk format.
    expect(state.all[newPath].serverConfig?.serverIcon).toBe('server-icon.png')
  })

  test('self-heals an icon URL poisoned by a former rename on load', async () => {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
    await writeFile(join(instancePath, 'icon.png'), png)
    const staleUrl = `http://launcher/media?path=${join(appDataPath, 'instances', 'Renamed Away', 'icon.png')}`
    await writeJson(join(instancePath, 'instance.json'), {
      ...createInstance(instancePath),
      // Match the folder name so the load-time folder migration stays inert.
      name: 'test',
      icon: staleUrl,
    })
    const state = new InstanceState() as InstanceState & { subscribe: ReturnType<typeof vi.fn> }
    state.subscribe = vi.fn()
    const service = createService(state)

    expect(await service.loadInstance(instancePath)).toBe(true)

    // The stale URL points at a folder that no longer exists; the icon file
    // inside the current folder is picked up instead of staying broken.
    expect(state.all[instancePath].icon).toBe(`http://launcher/media?path=${join(instancePath, 'icon.png')}`)
  })

  test('renames an instance with a persisted relative icon without losing it', async () => {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
    await writeFile(join(instancePath, 'icon.png'), png)
    await writeJson(join(instancePath, 'instance.json'), {
      ...createInstance(instancePath),
      // Match the folder name so the load-time folder migration stays inert.
      name: 'test',
      icon: 'icon.png',
    })
    const state = new InstanceState() as InstanceState & { subscribe: ReturnType<typeof vi.fn> }
    state.subscribe = vi.fn()
    const service = createService(state)

    expect(await service.loadInstance(instancePath)).toBe(true)
    // Loading resolves the persisted relative reference into a media URL.
    expect(state.all[instancePath].icon).toBe(`http://launcher/media?path=${join(instancePath, 'icon.png')}`)

    const newPath = join(dirname(instancePath), filenamify('Renamed Pack', { replacement: '_' }))
    await service.editInstance({
      instancePath,
      name: 'Renamed Pack',
    })

    // The rename moves the folder without touching the icon file, re-anchors
    // the in-memory URL, and keeps the portable relative form on disk.
    expect(await pathExists(join(newPath, 'icon.png'))).toBe(true)
    expect(state.all[newPath].icon).toBe(`http://launcher/media?path=${join(newPath, 'icon.png')}`)
    expect(await pathExists(instancePath)).toBe(false)
    expect((await readJson(join(newPath, 'instance.json'))).icon).toBe('icon.png')
  })

  test('keeps the icon when a rename payload carries the stale pre-rename icon URL', async () => {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
    await writeFile(join(instancePath, 'icon.png'), png)
    await writeJson(join(instancePath, 'instance.json'), {
      ...createInstance(instancePath),
      // Match the folder name so the load-time folder migration stays inert.
      name: 'test',
      icon: 'icon.png',
    })
    const state = new InstanceState() as InstanceState & { subscribe: ReturnType<typeof vi.fn> }
    state.subscribe = vi.fn()
    const service = createService(state)

    expect(await service.loadInstance(instancePath)).toBe(true)
    // The form the renderer submits can still hold the pre-rename media URL.
    const staleIcon = `http://launcher/media?path=${join(instancePath, 'icon.png')}`

    const newPath = join(dirname(instancePath), filenamify('Renamed Pack', { replacement: '_' }))
    await service.editInstance({
      instancePath,
      name: 'Renamed Pack',
      icon: staleIcon,
    })

    // The stale URL must not be treated as an outside icon to copy in: the
    // moved file survives and the reference stays anchored to the folder.
    expect(await pathExists(join(newPath, 'icon.png'))).toBe(true)
    expect(state.all[newPath].icon).toBe(`http://launcher/media?path=${join(newPath, 'icon.png')}`)
    expect(await pathExists(instancePath)).toBe(false)
    expect((await readJson(join(newPath, 'instance.json'))).icon).toBe('icon.png')
  })

  test('re-anchors a stale serverIcon URL carried by a rename payload', async () => {
    const state = new InstanceState() as InstanceState & { subscribe: ReturnType<typeof vi.fn> }
    state.subscribe = vi.fn()
    state.instanceAdd(createInstance(instancePath))
    const staleServerIcon = `http://launcher/media?path=${join(instancePath, 'server-icon.png')}`
    state.all[instancePath].serverConfig = { serverIcon: staleServerIcon } as any
    const service = createService(state)

    const newPath = join(dirname(instancePath), filenamify('Renamed Server', { replacement: '_' }))
    await service.editInstance({
      instancePath,
      name: 'Renamed Server',
      serverConfig: { serverIcon: staleServerIcon } as any,
    })

    // The payload value is re-anchored with the moved folder instead of
    // persisting a poisoned absolute URL pointing at the old path.
    expect(state.all[newPath].serverConfig?.serverIcon).toBe(`http://launcher/media?path=${join(newPath, 'server-icon.png')}`)
  })

  test('keeps the current icon when the incoming icon source is gone', async () => {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
    await writeFile(join(instancePath, 'icon.png'), png)
    await writeJson(join(instancePath, 'instance.json'), {
      ...createInstance(instancePath),
      name: 'test',
      icon: 'icon.png',
    })
    const state = new InstanceState() as InstanceState & { subscribe: ReturnType<typeof vi.fn> }
    state.subscribe = vi.fn()
    const service = createService(state)

    expect(await service.loadInstance(instancePath)).toBe(true)
    const iconUrl = `http://launcher/media?path=${join(instancePath, 'icon.png')}`
    const goneIcon = `http://launcher/media?path=${join(appDataPath, 'instances', 'Gone', 'icon.png')}`

    await service.editInstance({
      instancePath,
      icon: goneIcon,
    })

    // The failed store must not delete the existing icon, and the reference
    // must stay on the current icon instead of being wiped.
    expect(await pathExists(join(instancePath, 'icon.png'))).toBe(true)
    expect(state.all[instancePath].icon).toBe(iconUrl)
  })
})