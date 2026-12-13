import type { InstanceFile, InstanceUpstream } from '@xmcl/instance'
import { TaskState } from '@xmcl/runtime-api'
import { createHash } from 'crypto'
import { ensureDir, mkdtemp, pathExists, readFile, readJson, rm, writeFile } from 'fs-extra'
import { tmpdir } from 'os'
import { dirname, join } from 'path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import MutexManager from '~/app/MutexManager'
import { kDownloadOptions } from '~/network'
import { downloadInstanceFiles } from './utils/downloadInstanceFiles'

vi.mock('~/app', () => ({
  Inject: () => () => {},
  LauncherApp: class LauncherApp {},
  LauncherAppKey: Symbol('LauncherAppKey'),
}))

vi.mock('~/infra', () => ({
  ZipManager: class ZipManager {},
  kTasks: Symbol('kTasks'),
}))

vi.mock('~/instance/InstanceService', () => ({
  InstanceService: class InstanceService {},
}))

vi.mock('~/instance/InstanceModsGroupService', () => ({
  InstanceModsGroupService: class InstanceModsGroupService {},
}))

vi.mock('~/peer', () => ({
  kPeerFacade: Symbol('kPeerFacade'),
}))

vi.mock('./utils/downloadInstanceFiles', () => ({
  downloadInstanceFiles: vi.fn(),
}))

vi.mock('./utils/resolveInstanceFiles', () => ({
  resolveInstanceFiles: vi.fn().mockResolvedValue(false),
}))

const { InstanceInstallService } = await import('./InstanceInstallService')
const { InstanceService } = await import('~/instance/InstanceService')

function sha1Of(content: string): string {
  return createHash('sha1').update(content).digest('hex')
}

function makeFile(path: string, content: string): InstanceFile {
  return {
    path,
    size: Buffer.byteLength(content),
    hashes: { sha1: sha1Of(content) },
    downloads: [`https://example.invalid/${path}`],
  }
}

describe('InstanceInstallService local modpack in-place update', () => {
  const roots: string[] = []

  afterEach(async () => {
    vi.restoreAllMocks()
    await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
  })

  async function createService(root: string, fileContents: Record<string, string>) {
    const mockedDownload = vi.mocked(downloadInstanceFiles)
    mockedDownload.mockImplementation(async (options, finished) => {
      await Promise.all(
        options.map(async ({ options: download, file }) => {
          await ensureDir(dirname(download.destination))
          await writeFile(download.destination, fileContents[file.path] ?? file.hashes.sha1)
          finished.add(file.path)
        }),
      )
    })

    const logger = { log: vi.fn(), warn: vi.fn(), error: vi.fn() }
    const instanceService = {
      state: { all: { [join(root, 'instance')]: { upstream: undefined } } as Record<string, any> },
      registerRemoveHandler: vi.fn(() => vi.fn()),
    }
    const app = {
      appDataPath: root,
      minecraftDataPath: root,
      platform: { os: 'osx' },
      emit: vi.fn(),
      controller: { broadcast: vi.fn() },
      getLogger: () => logger,
      mutex: undefined as any,
      registry: {
        get: vi.fn(async (key: unknown) => {
          if (key === kDownloadOptions) return {}
          if (key === InstanceService) return instanceService
          throw new Error(`Unexpected registry key: ${String(key)}`)
        }),
      },
    } as any
    app.mutex = new MutexManager(app)

    const tasks = {
      create: vi.fn((options: any) => ({
        substate: {},
        state: TaskState.Running,
        controller: new AbortController(),
        complete: vi.fn(),
        fail: vi.fn(),
        update: vi.fn(),
        wrap: <T>(promise: Promise<T>) => promise,
        ...options,
      })),
    } as any

    const resourceManager = {
      getSnapshotByHash: vi.fn(async () => undefined),
      getSnapshotByDomainedPath: vi.fn(async () => undefined),
      getSnapshot: vi.fn(async (file: { path: string }) => ({
        sha1: sha1Of(await readFile(file.path, 'utf8')),
      })),
      validateSnapshotFile: vi.fn(async () => undefined),
      updateMetadata: vi.fn(async () => []),
    } as any

    const worker = {
      checksum: vi.fn(async (filePath: string, algorithm: string) => {
        const content = await readFile(filePath)
        return createHash(algorithm).update(content).digest('hex')
      }),
    } as any

    const service = new InstanceInstallService(
      app,
      resourceManager,
      tasks,
      worker,
      {} as any,
      {} as any,
    )
    return service
  }

  it('diffs v1 -> v2 local-modpack, removes old mods, preserves untracked map data, and skips excluded client files without deleting them', async () => {
    const root = await mkdtemp(join(tmpdir(), 'xmcl-local-modpack-update-'))
    roots.push(root)
    const instancePath = join(root, 'instance')
    await ensureDir(instancePath)

    const v1Contents: Record<string, string> = {
      'mods/old-mod-1.0.jar': 'old-mod-v1',
      'mods/shared-mod.jar': 'shared-v1',
      'options.txt': 'fov:70\n',
    }
    const v2Contents: Record<string, string> = {
      'mods/new-mod-2.0.jar': 'new-mod-v2',
      'mods/shared-mod.jar': 'shared-v1',
      'options.txt': 'fov:90\n',
    }

    const activeContents: Record<string, string> = { ...v1Contents }
    const service = await createService(root, activeContents)

    const upstreamV1: InstanceUpstream = {
      type: 'local-modpack',
      id: 'friends-smp-uuid',
      version: '1.0.0',
      name: 'Friends SMP',
    }

    // 1. Install v1
    await service.installInstanceFiles({
      path: instancePath,
      upstream: upstreamV1,
      files: [
        makeFile('mods/old-mod-1.0.jar', v1Contents['mods/old-mod-1.0.jar']),
        makeFile('mods/shared-mod.jar', v1Contents['mods/shared-mod.jar']),
        makeFile('options.txt', v1Contents['options.txt']),
      ],
    })

    // User customizes options.txt and generates untracked Xaero map data + save
    await writeFile(join(instancePath, 'options.txt'), 'fov:110\nkey_jump:key.keyboard.space\n')
    await ensureDir(join(instancePath, 'XaeroWaypoints/smp'))
    await writeFile(join(instancePath, 'XaeroWaypoints/smp/waypoints.txt'), 'home:0:64:0')
    await ensureDir(join(instancePath, 'saves/MyWorld'))
    await writeFile(join(instancePath, 'saves/MyWorld/level.dat'), 'world-bytes')

    // 2. Update to v2 with options.txt excluded (Preserve client settings & map data)
    Object.assign(activeContents, v2Contents)
    const upstreamV2: InstanceUpstream = {
      type: 'local-modpack',
      id: 'friends-smp-uuid',
      version: '2.0.0',
      name: 'Friends SMP',
    }

    await service.installInstanceFiles({
      path: instancePath,
      upstream: upstreamV2,
      files: [
        makeFile('mods/new-mod-2.0.jar', v2Contents['mods/new-mod-2.0.jar']),
        makeFile('mods/shared-mod.jar', v2Contents['mods/shared-mod.jar']),
        makeFile('options.txt', v2Contents['options.txt']),
      ],
      excludePaths: ['options.txt'],
    })

    // Old mod removed, new mod added, shared mod kept
    expect(await pathExists(join(instancePath, 'mods/old-mod-1.0.jar'))).toBe(false)
    expect(await readFile(join(instancePath, 'mods/new-mod-2.0.jar'), 'utf8')).toBe('new-mod-v2')
    expect(await readFile(join(instancePath, 'mods/shared-mod.jar'), 'utf8')).toBe('shared-v1')

    // CRITICAL: excluded options.txt was NOT overwritten AND NOT deleted!
    expect(await readFile(join(instancePath, 'options.txt'), 'utf8')).toBe(
      'fov:110\nkey_jump:key.keyboard.space\n',
    )

    // Untracked map data and saves preserved
    expect(await readFile(join(instancePath, 'XaeroWaypoints/smp/waypoints.txt'), 'utf8')).toBe(
      'home:0:64:0',
    )
    expect(await readFile(join(instancePath, 'saves/MyWorld/level.dat'), 'utf8')).toBe(
      'world-bytes',
    )

    // instance-lock.json updated to v2 upstream
    const lock = await readJson(join(instancePath, 'instance-lock.json'))
    expect(lock.upstream).toEqual(upstreamV2)
  })

  it('rejects mismatched upstream by default and allows baseline diffing when allowUpstreamSwitch is true', async () => {
    const root = await mkdtemp(join(tmpdir(), 'xmcl-upstream-switch-'))
    roots.push(root)
    const instancePath = join(root, 'instance')
    await ensureDir(instancePath)

    const contents: Record<string, string> = {
      'mods/mod-a.jar': 'mod-a',
      'mods/mod-b.jar': 'mod-b',
    }
    const service = await createService(root, contents)

    await service.installInstanceFiles({
      path: instancePath,
      upstream: { type: 'modrinth-modpack', projectId: 'proj-1', versionId: 'ver-1' },
      files: [makeFile('mods/mod-a.jar', 'mod-a')],
    })

    const localUpstream: InstanceUpstream = {
      type: 'local-modpack',
      id: 'new-local-id',
      name: 'Custom Fork',
    }

    // Without allowUpstreamSwitch, preview & install reject with InstanceUpstreamError
    await expect(
      service.previewInstanceFiles({
        path: instancePath,
        upstream: localUpstream,
        files: [makeFile('mods/mod-b.jar', 'mod-b')],
      }),
    ).rejects.toThrow('The instance is locked by another upstream')

    // With allowUpstreamSwitch: true, preview computes removal of mod-a and addition of mod-b
    const preview = await service.previewInstanceFiles({
      path: instancePath,
      upstream: localUpstream,
      files: [makeFile('mods/mod-b.jar', 'mod-b')],
      allowUpstreamSwitch: true,
    })
    expect(preview.find((u) => u.file.path === 'mods/mod-a.jar')?.operation).toMatch(
      /^(backup-)?remove$/,
    )
    expect(preview.find((u) => u.file.path === 'mods/mod-b.jar')?.operation).toBe('add')

    // And install applies the switch cleanly
    await service.installInstanceFiles({
      path: instancePath,
      upstream: localUpstream,
      files: [makeFile('mods/mod-b.jar', 'mod-b')],
      allowUpstreamSwitch: true,
    })
    expect(await pathExists(join(instancePath, 'mods/mod-a.jar'))).toBe(false)
    expect(await readFile(join(instancePath, 'mods/mod-b.jar'), 'utf8')).toBe('mod-b')
  })
})
