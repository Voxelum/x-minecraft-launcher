import { createWriteStream } from 'node:fs'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { ModrinthV2Client } from '@xmcl/modrinth'
import { serverPackTarget } from '@xmcl/runtime-api'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ZipFile } from 'yazl'
import { downloadModpackUrl } from './downloadModpackUrl'
import { ModpackService } from './ModpackService'

vi.mock('create-desktop-shortcuts/src/windows.vbs', () => ({ default: '' }))

const sha1 = (content: string) => createHash('sha1').update(content).digest('hex')
vi.mock('./downloadModpackUrl', () => ({ downloadModpackUrl: vi.fn() }))
vi.mock('~/app', () => ({
  Inject: () => () => {},
  LauncherApp: class {},
  LauncherAppKey: Symbol('LauncherAppKey'),
  kGameDataPath: Symbol('kGameDataPath'),
}))
vi.mock('~/infra', () => ({ ZipManager: class {}, kTasks: Symbol('kTasks') }))
vi.mock('~/instance', () => ({ InstanceService: class {} }))
vi.mock('~/instanceIO', () => ({ InstanceInstallService: class {} }))
vi.mock('~/launch', () => ({ VersionService: class {} }))
vi.mock('~/user', () => ({ UserService: class {} }))
vi.mock('~/market', () => ({ kMarketProvider: Symbol('kMarketProvider') }))
vi.mock('~/network', () => ({ kDownloadOptions: Symbol('kDownloadOptions') }))
vi.mock('~/resource', () => ({ kResourceManager: Symbol('kResourceManager'), kResourceWorker: Symbol('kResourceWorker') }))
vi.mock('~/service', () => ({
  ExposeServiceKey: () => () => {},
  ServiceStateManager: class {},
  AbstractService: class {},
}))

describe('installCurseforgeServerPack', () => {
  const roots: string[] = []
  afterEach(async () => {
    await Promise.all(roots.splice(0).map(path => rm(path, { recursive: true, force: true })))
  })

  async function fixture(serverPackCreator = false) {
    const root = await mkdtemp(join(tmpdir(), 'xmcl-server-install-'))
    roots.push(root)
    const archive = join(root, 'server.zip')
    const zip = new ZipFile()
    zip.addBuffer(Buffer.from('server only'), 'pack/server.jar')
    zip.addBuffer(Buffer.from('server mod'), 'pack/mods/server.jar')
    if (serverPackCreator) {
      zip.addBuffer(Buffer.from(JSON.stringify({
        files: [{ path: 'config/example.toml' }], minecraftVersion: '1.20.1',
        modloader: 'Forge', modloaderVersion: '47.4.28', serverPackCreatorVersion: '8.1.2',
      })), 'pack/manifest.json')
      zip.addBuffer(Buffer.from('MINECRAFT_VERSION=1.20.1\nMODLOADER=Forge\nMODLOADER_VERSION=47.4.28'), 'pack/variables.txt')
      zip.addBuffer(Buffer.from('#!/usr/bin/env bash'), 'pack/start.sh')
    }
    const writing = pipeline(zip.outputStream, createWriteStream(archive))
    zip.end()
    await writing
    const clientPath = join(root, 'instances', 'Pack')
    await mkdir(clientPath, { recursive: true })
    await writeFile(join(clientPath, 'client.txt'), 'untouched')

    const client = {
      getMod: vi.fn().mockResolvedValue({ id: 1, name: 'Pack', authors: [], summary: 'Server pack' }),
      getModFile: vi.fn().mockResolvedValue({ id: 2, modId: 1, gameVersions: ['1.20.1'] }),
    }
    const createInstance = vi.fn(async ({ path }: { path: string }) => path)
    const setInstanceModpackMetadata = vi.fn()
    const service: ModpackService = Object.create(ModpackService.prototype)
    Reflect.set(service, 'app', { registry: { get: vi.fn().mockResolvedValue(client) } })
    Reflect.set(service, 'getPath', (...paths: string[]) => join(root, ...paths))
    Reflect.set(service, 'warn', vi.fn())
    Reflect.set(service, 'instanceService', {
      createInstance,
      getInstanceModpackMetadata: vi.fn().mockResolvedValue(undefined),
      setInstanceModpackMetadata,
      inheritModpackVersion: vi.fn().mockResolvedValue(undefined),
    })
    service.downloadCurseforgeServerPack = vi.fn().mockResolvedValue(archive)
    return { root, clientPath, service, createInstance, setInstanceModpackMetadata }
  }

  it('extracts and registers a separate server without modifying client files', async () => {
    const { root, clientPath, service, createInstance } = await fixture()
    const path = await service.installCurseforgeServerPack(1, 2)
    expect(path).toBe(join(root, 'server_instances', 'Pack Server'))
    expect(await readFile(join(path, 'server.jar'), 'utf8')).toBe('server only')
    expect(await readFile(join(path, 'mods', 'server.jar'), 'utf8')).toBe('server mod')
    expect(await readdir(clientPath)).toEqual(['client.txt'])
    expect(createInstance).toHaveBeenCalledWith(expect.objectContaining({
      path, instanceType: 'serverInstance',
      upstream: { type: 'curseforge-modpack', modId: 1, fileId: 2 },
    }))
    // The second install follows the shared collision rule: the folder --
    // and the display name synced from it -- gain the readable " (2)" suffix.
    expect(await service.installCurseforgeServerPack(1, 2)).toBe(`${path} (2)`)
  })

  it('stores runtime versions from a ServerPackCreator manifest', async () => {
    const { service, createInstance, setInstanceModpackMetadata } = await fixture(true)
    const path = await service.installCurseforgeServerPack(1, 2)
    expect(createInstance).toHaveBeenCalledWith(expect.objectContaining({
      path,
      runtime: { minecraft: '1.20.1', forge: '47.4.28' },
    }))
    expect(await readFile(join(path, 'manifest.json'), 'utf8')).toContain('serverPackCreatorVersion')
    // A ServerPackCreator manifest carries no pack version, so only the
    // emitted-file manifest (the update diff baseline) is recorded.
    expect(setInstanceModpackMetadata).toHaveBeenCalledWith(path, expect.objectContaining({
      serverPackFiles: expect.arrayContaining([
        expect.objectContaining({ path: 'server.jar' }),
        expect.objectContaining({ path: 'mods/server.jar' }),
      ]),
    }))
  })

  it('removes a reserved server directory if registration fails', async () => {
    const { root, service, createInstance } = await fixture()
    createInstance.mockRejectedValueOnce(new Error('registration failed'))
    await expect(service.installCurseforgeServerPack(1, 2)).rejects.toThrow('registration failed')
    expect(await readdir(join(root, 'server_instances'))).toEqual([])
  })
})

describe('updateServerInstance', () => {
  const roots: string[] = []
  afterEach(async () => {
    await Promise.all(roots.splice(0).map(path => rm(path, { recursive: true, force: true })))
  })

  async function fixture(
    entries: Array<[string, string]> = [
      ['pack/mods/new.jar', 'new mod'],
      ['pack/start.sh', '#!/usr/bin/env bash'],
    ],
    archiveName = 'server.zip',
  ) {
    const root = await mkdtemp(join(tmpdir(), 'xmcl-server-update-'))
    roots.push(root)
    const archive = join(root, archiveName)
    const zip = new ZipFile()
    for (const [name, content] of entries) {
      zip.addBuffer(Buffer.from(content), name)
    }
    const writing = pipeline(zip.outputStream, createWriteStream(archive))
    zip.end()
    await writing
    const instancePath = join(root, 'instances', 'Pack Server')
    await mkdir(join(instancePath, 'mods'), { recursive: true })
    // Stateful metadata mock: the version recording and the emitted-file
    // manifest recording both read the previous value, like the real file.
    let stored: Record<string, unknown> | undefined
    const setInstanceModpackMetadata = vi.fn(async (_instancePath: string, metadata: Record<string, unknown>) => {
      stored = metadata
    })
    const inheritModpackVersion = vi.fn().mockResolvedValue(undefined)
    const service: ModpackService = Object.create(ModpackService.prototype)
    Reflect.set(service, 'warn', vi.fn())
    Reflect.set(service, 'instanceService', {
      state: { all: { [instancePath]: { path: instancePath, instanceType: 'serverInstance', creationDate: 1, upstream: { type: 'modrinth-modpack', projectId: 'project', versionId: 'old' } } } },
      getInstanceModpackMetadata: vi.fn(async () => stored),
      setInstanceModpackMetadata,
      inheritModpackVersion,
    })
    return { root, instancePath, service, setInstanceModpackMetadata, inheritModpackVersion, getStored: () => stored, setStored: (metadata: Record<string, unknown>) => { stored = metadata } }
  }

  it('replaces a stale recorded version with the archive-name label when the pack ships no manifest', async () => {
    const { root, instancePath, service, getStored, setStored } = await fixture(
      undefined,
      'Break Out 2.21_server_files.zip',
    )
    setStored({ version: 0, modpackVersion: '1.8' })
    await service.updateServerInstance(join(root, 'Break Out 2.21_server_files.zip'), instancePath)
    expect(getStored()?.modpackVersion).toBe('2.21')
  })

  it('rejects stale previews and confirmations before writing to a replaced instance', async () => {
    const { root, instancePath, service, setInstanceModpackMetadata } = await fixture()
    const archive = join(root, 'server.zip')
    const instance = Reflect.get(service, 'instanceService').state.all[instancePath]
    const expectedTarget = serverPackTarget(instance)
    await service.previewServerPackUpdate(archive, instancePath, { expectedTarget })
    instance.creationDate++
    await expect(service.updateServerInstance(archive, instancePath, { expectedTarget })).rejects.toThrow('target changed')
    instance.creationDate--
    instance.upstream.versionId = 'other'
    await expect(service.previewServerPackUpdate(archive, instancePath, { expectedTarget })).rejects.toThrow('target changed')
    instance.instanceType = 'client'
    await expect(service.updateServerInstance(archive, instancePath)).rejects.toThrow('target changed')
    expect(await readdir(instancePath)).toEqual(['mods'])
    expect(setInstanceModpackMetadata).not.toHaveBeenCalled()
  })

  it('checks the target again after awaiting download options', async () => {
    const { root, instancePath, service } = await fixture([
      ['modrinth.index.json', JSON.stringify({ formatVersion: 1, game: 'minecraft', versionId: 'new', name: 'Pack', files: [] })],
      ['overrides/config/override.cfg', 'merged'],
    ])
    const instance = Reflect.get(service, 'instanceService').state.all[instancePath]
    const expectedTarget = serverPackTarget(instance)
    Reflect.set(service, 'app', { registry: { get: async () => {
      instance.creationDate++
      return {}
    } } })
    await expect(service.updateServerInstance(join(root, 'server.zip'), instancePath, { expectedTarget, modrinth: true })).rejects.toThrow('target changed')
    expect(await readdir(instancePath)).toEqual(['mods'])
  })

  it('overwrites existing files and strips the wrapper folder', async () => {
    const { root, instancePath, service } = await fixture()
    // The instance already carries an older copy of one pack file plus a
    // file the new pack drops: the exclusive-create flag used at creation
    // would reject the former, and the latter is expected to stay.
    await writeFile(join(instancePath, 'mods', 'new.jar'), 'stale')
    await writeFile(join(instancePath, 'mods', 'dropped.jar'), 'keep')
    await service.updateServerInstance(join(root, 'server.zip'), instancePath)
    expect(await readFile(join(instancePath, 'mods', 'new.jar'), 'utf8')).toBe('new mod')
    expect(await readFile(join(instancePath, 'start.sh'), 'utf8')).toBe('#!/usr/bin/env bash')
    expect(await readFile(join(instancePath, 'mods', 'dropped.jar'), 'utf8')).toBe('keep')
  })

  it('backs up overwritten and removed files under .backups before touching the disk', async () => {
    const { root, instancePath, service } = await fixture()
    await writeFile(join(instancePath, 'mods', 'new.jar'), 'stale')
    await writeFile(join(instancePath, 'mods', 'dropped.jar'), 'keep')
    await service.updateServerInstance(join(root, 'server.zip'), instancePath, {
      removePaths: ['mods/dropped.jar'],
    })
    const groups = await readdir(join(instancePath, '.backups'))
    expect(groups).toHaveLength(1)
    const backupDir = join(instancePath, '.backups', groups[0])
    // Overwritten files keep their old content and removed files survive
    // there, while the instance itself carries the new pack state.
    expect(await readFile(join(backupDir, 'mods', 'new.jar'), 'utf8')).toBe('stale')
    expect(await readFile(join(backupDir, 'mods', 'dropped.jar'), 'utf8')).toBe('keep')
    expect(await readFile(join(instancePath, 'mods', 'new.jar'), 'utf8')).toBe('new mod')
    expect(await readdir(join(instancePath, 'mods'))).toEqual(['new.jar'])
  })

  it('rejects a pack containing reserved instance files', async () => {
    const { root, instancePath, service } = await fixture([['instance.json', '{}']])
    await expect(service.updateServerInstance(join(root, 'server.zip'), instancePath)).rejects.toThrow('reserved')
  })

  it('keeps approved removals when the extraction fails', async () => {
    const { root, instancePath, service } = await fixture([['instance.json', '{}']])
    await writeFile(join(instancePath, 'mods', 'dropped.jar'), 'keep')
    await expect(
      service.updateServerInstance(join(root, 'server.zip'), instancePath, { removePaths: ['mods/dropped.jar'] }),
    ).rejects.toThrow('reserved')
    // Deferred deletion: a failed extraction leaves the old files in place.
    expect(await readFile(join(instancePath, 'mods', 'dropped.jar'), 'utf8')).toBe('keep')
  })

  it('records the version shipped in the extracted manifest', async () => {
    const { root, instancePath, service, setInstanceModpackMetadata, inheritModpackVersion } = await fixture([
      ['mods/new.jar', 'new mod'],
      ['modrinth.index.json', JSON.stringify({ formatVersion: 1, game: 'minecraft', versionId: '1.5.0', name: 'Pack', files: [] })],
    ])
    await service.updateServerInstance(join(root, 'server.zip'), instancePath)
    expect(setInstanceModpackMetadata).toHaveBeenCalledWith(instancePath, expect.objectContaining({ modpackVersion: '1.5.0' }))
    expect(inheritModpackVersion).not.toHaveBeenCalled()
  })

  it('falls back to the provided label, then to same-origin inheritance', async () => {
    const { root, instancePath, service, setInstanceModpackMetadata, inheritModpackVersion } = await fixture([
      ['mods/new.jar', 'new mod'],
    ])
    const archive = join(root, 'server.zip')
    await service.updateServerInstance(archive, instancePath, { version: '2.21' })
    expect(setInstanceModpackMetadata).toHaveBeenCalledWith(instancePath, expect.objectContaining({ modpackVersion: '2.21' }))
    expect(inheritModpackVersion).not.toHaveBeenCalled()

    setInstanceModpackMetadata.mockClear()
    inheritModpackVersion.mockClear()
    await service.updateServerInstance(archive, instancePath)
    // No manifest version and no label: the recorded version survives and
    // the emitted-file manifest is still rewritten for the next diff.
    expect(setInstanceModpackMetadata).toHaveBeenCalledWith(instancePath, expect.objectContaining({
      modpackVersion: '2.21',
      serverPackFiles: expect.any(Array),
    }))
    expect(inheritModpackVersion).toHaveBeenCalledWith(instancePath)
  })

  it('deletes approved removals, skips excluded entries and keeps untracked files', async () => {
    const { root, instancePath, service, getStored } = await fixture()
    await writeFile(join(instancePath, 'mods', 'dropped.jar'), 'stale')
    await mkdir(join(instancePath, 'config'), { recursive: true })
    await writeFile(join(instancePath, 'config', 'generated.cfg'), 'user edited')
    // Seed the emitted manifest as the previous in-place update would have.
    Reflect.set(service, 'instanceService', {
      ...Reflect.get(service, 'instanceService'),
      getInstanceModpackMetadata: vi.fn(async () => ({
        serverPackFiles: [{ path: 'mods/dropped.jar', sha1: sha1('stale') }],
      })),
    })
    await service.updateServerInstance(join(root, 'server.zip'), instancePath, {
      removePaths: ['mods/dropped.jar'],
      excludePaths: ['start.sh'],
    })
    expect(await readFile(join(instancePath, 'mods', 'new.jar'), 'utf8')).toBe('new mod')
    await expect(readFile(join(instancePath, 'mods', 'dropped.jar'))).rejects.toThrow()
    // Excluded pack entries are not written, and files the pack never
    // shipped (runtime-generated configs) stay untouched.
    await expect(readFile(join(instancePath, 'start.sh'))).rejects.toThrow()
    expect(await readFile(join(instancePath, 'config', 'generated.cfg'), 'utf8')).toBe('user edited')
    expect(getStored()?.serverPackFiles).toEqual([
      { path: 'mods/new.jar', sha1: sha1('new mod') },
    ])
  })

  it('previews removals, edited removals and adds without touching untracked files', async () => {
    const { root, instancePath, service } = await fixture([['mods/new.jar', 'new mod']])
    await writeFile(join(instancePath, 'mods', 'old.jar'), 'old')
    await writeFile(join(instancePath, 'mods', 'edited.jar'), 'user edit')
    await mkdir(join(instancePath, 'config'), { recursive: true })
    await writeFile(join(instancePath, 'config', 'generated.cfg'), 'generated')
    Reflect.set(service, 'instanceService', {
      ...Reflect.get(service, 'instanceService'),
      getInstanceModpackMetadata: vi.fn(async () => ({
        serverPackFiles: [
          { path: 'mods/old.jar', sha1: sha1('old') },
          { path: 'mods/edited.jar', sha1: sha1('pristine') },
        ],
      })),
    })
    const { delta } = await service.previewServerPackUpdate(join(root, 'server.zip'), instancePath)
    const operations = new Map(delta.map(update => [update.file.path, update.operation]))
    expect(operations.get('mods/new.jar')).toBe('add')
    // Pristine dropped file: safe to delete so the mod regenerates defaults.
    expect(operations.get('mods/old.jar')).toBe('remove')
    // User-edited dropped file: flagged, never silently deleted.
    expect(operations.get('mods/edited.jar')).toBe('backup-remove')
    // Files the pack never shipped never appear in the plan.
    expect(operations.has('config/generated.cfg')).toBe(false)
  })

  it('updates a Modrinth mrpack in place and records its versionId', async () => {
    const { root, instancePath, service, setInstanceModpackMetadata, inheritModpackVersion } = await fixture([
      ['modrinth.index.json', JSON.stringify({ formatVersion: 1, game: 'minecraft', versionId: '3.1.4', name: 'Pack', files: [] })],
      ['overrides/config/override.cfg', 'merged'],
    ])
    // The mrpack branch reads download options from the app registry.
    Reflect.set(service, 'app', { registry: { get: vi.fn().mockResolvedValue({}) } })
    await service.updateServerInstance(join(root, 'server.zip'), instancePath, { modrinth: true })
    // The overrides merge over the instance root, like the creation flow.
    expect(await readFile(join(instancePath, 'config', 'override.cfg'), 'utf8')).toBe('merged')
    expect(setInstanceModpackMetadata).toHaveBeenCalledWith(instancePath, expect.objectContaining({ modpackVersion: '3.1.4' }))
    expect(inheritModpackVersion).not.toHaveBeenCalled()
  })
})

describe('installModrinthServerPack', () => {
  const roots: string[] = []
  afterEach(async () => {
    await Promise.all(roots.splice(0).map(path => rm(path, { recursive: true, force: true })))
  })

  it('detects a bundled loader that the manifest does not declare', async () => {
    const root = await mkdtemp(join(tmpdir(), 'xmcl-modrinth-server-'))
    roots.push(root)
    // Build a .mrpack whose index only declares Minecraft; the Forge library
    // ships through server-overrides, like many real server packs do.
    const archive = join(root, 'pack.mrpack')
    const zip = new ZipFile()
    zip.addBuffer(Buffer.from(JSON.stringify({
      formatVersion: 1,
      game: 'minecraft',
      name: 'Project Infinity',
      versionId: '0.1',
      dependencies: { minecraft: '1.20.1' },
      files: [],
    })), 'modrinth.index.json')
    zip.addBuffer(Buffer.from('forge jar'), 'server-overrides/libraries/net/minecraftforge/forge/1.20.1-47.4.28/forge-1.20.1-47.4.28.jar')
    const writing = pipeline(zip.outputStream, createWriteStream(archive))
    zip.end()
    await writing

    const client = {
      getProject: vi.fn().mockResolvedValue({ id: 'p1', title: 'Project Infinity', description: 'x' }),
      getProjectVersion: vi.fn().mockResolvedValue({
        project_id: 'p1',
        files: [{ primary: true, url: 'https://example.invalid/pack.mrpack', filename: 'pack.mrpack' }],
      }),
    }
    const createInstance = vi.fn(async ({ path }: { path: string }) => path)
    const setInstanceModpackMetadata = vi.fn()
    const service: ModpackService = Object.create(ModpackService.prototype)
    Reflect.set(service, 'app', {
      registry: { get: vi.fn(async (key: unknown) => (key === ModrinthV2Client ? client : {})) },
    })
    Reflect.set(service, 'getPath', (...paths: string[]) => join(root, ...paths))
    Reflect.set(service, 'warn', vi.fn())
    Reflect.set(service, 'instanceService', {
      createInstance,
      getInstanceModpackMetadata: vi.fn().mockResolvedValue(undefined),
      setInstanceModpackMetadata,
      inheritModpackVersion: vi.fn().mockResolvedValue(undefined),
    })
    vi.mocked(downloadModpackUrl).mockResolvedValue(archive)

    const path = await service.installModrinthServerPack('p1', 'v1')
    expect(createInstance).toHaveBeenCalledWith(expect.objectContaining({
      path,
      instanceType: 'serverInstance',
      runtime: expect.objectContaining({ minecraft: '1.20.1', forge: '47.4.28' }),
    }))
    // The mrpack manifest declares versionId; it is recorded as the pack version.
    expect(setInstanceModpackMetadata).toHaveBeenCalledWith(
      path,
      expect.objectContaining({ modpackVersion: '0.1' }),
    )
  })
})

describe('installLocalServerPack', () => {
  const roots: string[] = []
  afterEach(async () => {
    await Promise.all(roots.splice(0).map(path => rm(path, { recursive: true, force: true })))
  })

  // A minimal real 1x1 PNG: file-type walks the PNG chunk structure for the
  // icon.* candidates, so a bare signature would not be detected.
  const PNG_ICON = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
  // RIFF/WEBP is all file-type's 12-byte webp signature check needs.
  const WEBP_ICON = Buffer.from('RIFF\u0000\u0000\u0000\u0000WEBP', 'latin1')

  async function fixture(
    wrapper: boolean,
    loader: boolean,
    archiveName = 'My Pack.zip',
    icon?: { pack?: 'png' | 'webp' | 'junk'; server?: 'png' | 'junk' },
    manifestVersion?: string,
  ) {
    const root = await mkdtemp(join(tmpdir(), 'xmcl-local-server-'))
    roots.push(root)
    const archive = join(root, archiveName)
    const prefix = wrapper ? 'My Pack/' : ''
    const zip = new ZipFile()
    zip.addBuffer(Buffer.from('server mod'), `${prefix}mods/example.jar`)
    if (manifestVersion) {
      zip.addBuffer(Buffer.from(JSON.stringify({ name: 'My Pack', version: manifestVersion })), `${prefix}manifest.json`)
    }
    if (loader) zip.addBuffer(Buffer.from('x'), `${prefix}forge-1.20.1-47.2.0-installer.jar`)
    if (wrapper) zip.addBuffer(Buffer.from('#!/usr/bin/env bash'), `${prefix}start.sh`)
    if (icon?.pack) {
      const pack = icon.pack
      zip.addBuffer(
        pack === 'png' ? PNG_ICON : pack === 'webp' ? WEBP_ICON : Buffer.from('definitely not an image'),
        `${prefix}icon.${pack === 'webp' ? 'webp' : 'png'}`,
      )
    }
    if (icon?.server) zip.addBuffer(icon.server === 'png' ? PNG_ICON : Buffer.from('definitely not a png'), `${prefix}server-icon.png`)
    const writing = pipeline(zip.outputStream, createWriteStream(archive))
    zip.end()
    await writing
    const createInstance = vi.fn(async ({ path }: { path: string }) => path)
    const setInstanceModpackMetadata = vi.fn()
    const service: ModpackService = Object.create(ModpackService.prototype)
    Reflect.set(service, 'getPath', (...paths: string[]) => join(root, ...paths))
    Reflect.set(service, 'warn', vi.fn())
    Reflect.set(service, 'instanceService', {
      createInstance,
      getInstanceModpackMetadata: vi.fn().mockResolvedValue(undefined),
      setInstanceModpackMetadata,
      inheritModpackVersion: vi.fn().mockResolvedValue(undefined),
    })
    return { root, service, createInstance, archive, setInstanceModpackMetadata }
  }

  it('strips the wrapper directory and registers a server instance with the detected runtime', async () => {
    const { root, service, createInstance, archive } = await fixture(true, true)
    const path = await service.installLocalServerPack(archive)
    expect(path).toBe(join(root, 'server_instances', 'My Pack'))
    expect(await readFile(join(path, 'mods', 'example.jar'), 'utf8')).toBe('server mod')
    expect(createInstance).toHaveBeenCalledWith(expect.objectContaining({
      path,
      name: 'My Pack',
      instanceType: 'serverInstance',
      runtime: { minecraft: '1.20.1', forge: '47.2.0' },
    }))
  })

  it('honours an explicit name and omits the runtime when nothing is detectable', async () => {
    const { root, service, createInstance } = await fixture(false, false, 'whatever.zip')
    const path = await service.installLocalServerPack(join(root, 'whatever.zip'), { name: 'Custom Server' })
    expect(path).toBe(join(root, 'server_instances', 'Custom Server'))
    const payload = createInstance.mock.calls[0][0] as Record<string, unknown>
    expect(payload).toEqual(expect.objectContaining({
      path,
      name: 'Custom Server',
      instanceType: 'serverInstance',
    }))
    expect(payload).not.toHaveProperty('runtime')
  })

  it('adopts a bundled server-icon.png as the instance icon', async () => {
    // With the wrapper directory stripped, the icon must be adopted from the
    // extracted instance folder root as a portable relative reference.
    const { service, createInstance, archive } = await fixture(true, false, 'My Pack.zip', { server: 'png' })
    const path = await service.installLocalServerPack(archive)
    expect(createInstance).toHaveBeenCalledWith(expect.objectContaining({
      path,
      icon: 'server-icon.png',
    }))
    expect(await readFile(join(path, 'server-icon.png'))).toEqual(PNG_ICON)
  })

  it('prefers a bundled icon.png over server-icon.png', async () => {
    const { service, createInstance, archive } = await fixture(false, false, 'both.zip', { pack: 'png', server: 'png' })
    await service.installLocalServerPack(archive)
    expect(createInstance).toHaveBeenCalledWith(expect.objectContaining({ icon: 'icon.png' }))
  })

  it('adopts webp icons like the normal-instance store does', async () => {
    const { service, createInstance, archive } = await fixture(false, false, 'webp.zip', { pack: 'webp' })
    await service.installLocalServerPack(archive)
    expect(createInstance).toHaveBeenCalledWith(expect.objectContaining({ icon: 'icon.webp' }))
  })

  it('falls back to server-icon.png when the bundled icon is not an image', async () => {
    const { service, createInstance, archive } = await fixture(false, false, 'junk-icon.zip', { pack: 'junk', server: 'png' })
    await service.installLocalServerPack(archive)
    expect(createInstance).toHaveBeenCalledWith(expect.objectContaining({ icon: 'server-icon.png' }))
  })

  it('omits the icon when no bundled image is usable', async () => {
    const { service, createInstance, archive } = await fixture(false, false, 'junk.zip', { pack: 'junk', server: 'junk' })
    await service.installLocalServerPack(archive)
    expect(createInstance.mock.calls[0][0]).not.toHaveProperty('icon')
  })

  it('records the pack version from a manifest shipped in the zip', async () => {
    const { service, setInstanceModpackMetadata, archive } = await fixture(false, false, 'manifested.zip', undefined, '2.21')
    await service.installLocalServerPack(archive)
    expect(setInstanceModpackMetadata).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ modpackVersion: '2.21' }),
    )
  })
})
