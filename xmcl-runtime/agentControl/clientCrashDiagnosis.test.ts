import { describe, expect, it, vi } from 'vitest'
import { EventEmitter } from 'node:events'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { asInstanceId } from '@xmcl/runtime-api'
import {
  createAgentModDiagnosis,
  getModDependencies,
  getModsCompatiblity,
  type ModResourceLike,
} from '@xmcl/instance'
import { analyzeClientCrashEvidence, inspectModJar } from './serverCrashDiagnosis'
import { createServiceLauncherPort } from './servicePort'
import { describeDynamicToolConfirmation } from '../agent/dynamicTools'

function buildStoredZip(entries: Array<{ name: string; data: Buffer | string }>): Buffer {
  const localChunks: Buffer[] = []
  const centralChunks: Buffer[] = []
  let offset = 0
  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8')
    const dataBuf = typeof entry.data === 'string' ? Buffer.from(entry.data, 'utf8') : entry.data
    const localHeader = Buffer.alloc(30)
    localHeader.writeUInt32LE(0x04034b50, 0)
    localHeader.writeUInt16LE(20, 4)
    localHeader.writeUInt32LE(dataBuf.length, 18)
    localHeader.writeUInt32LE(dataBuf.length, 22)
    localHeader.writeUInt16LE(nameBuf.length, 26)
    localChunks.push(localHeader, nameBuf, dataBuf)

    const cdHeader = Buffer.alloc(46)
    cdHeader.writeUInt32LE(0x02014b50, 0)
    cdHeader.writeUInt16LE(20, 4)
    cdHeader.writeUInt16LE(20, 6)
    cdHeader.writeUInt32LE(dataBuf.length, 20)
    cdHeader.writeUInt32LE(dataBuf.length, 24)
    cdHeader.writeUInt16LE(nameBuf.length, 28)
    cdHeader.writeUInt32LE(offset, 42)
    centralChunks.push(cdHeader, nameBuf)
    offset += localHeader.length + nameBuf.length + dataBuf.length
  }
  const cdBuf = Buffer.concat(centralChunks)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(entries.length, 8)
  eocd.writeUInt16LE(entries.length, 10)
  eocd.writeUInt32LE(cdBuf.length, 12)
  eocd.writeUInt32LE(offset, 16)
  return Buffer.concat([...localChunks, cdBuf, eocd])
}

describe('mod_dependencies & mod_compatible breaks/conflicts/Quilt/NeoForge', () => {
  it('detects Fabric breaks & conflicts and multi-entry fabric arrays', () => {
    const mod: ModResourceLike = {
      metadata: {
        fabric: [
          {
            schemaVersion: 1,
            id: 'immediatelyfast',
            version: '1.3.3',
            depends: { fabricloader: '>=0.15.0', java: '>=17' },
            breaks: { memoryleakfix: '<=1.1.1', optifabric: '*' },
            conflicts: { vulkanmod: '*' },
          } as any,
          {
            schemaVersion: 1,
            id: 'embedded_lib',
            version: '1.0.0',
            depends: { minecraft: '1.20.1' },
          } as any,
        ],
      },
    }
    const deps = getModDependencies(mod).fabric!
    const runtime = {
      fabricloader: '0.16.10',
      java: '17',
      minecraft: '1.20.1',
      memoryleakfix: '1.1.0',
      vulkanmod: '0.4.0',
    }
    const details = getModsCompatiblity(deps, runtime)
    const diag = createAgentModDiagnosis([{ fileName: 'immediatelyfast.jar' }], { immediatelyfast: details }, {}, false)
    expect(diag.status).toBe('issues')
    expect(diag.incompatibilities).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ dependency: 'memoryleakfix', conflict: true, compatible: false }),
        expect.objectContaining({ dependency: 'vulkanmod', conflict: true, compatible: false }),
      ]),
    )
    // optifabric is NOT installed -> must NOT be reported as incompatible
    expect(diag.incompatibilities.some((i) => i.dependency === 'optifabric')).toBe(false)
  })

  it('detects Quilt depends/breaks and NeoForge type="incompatible"', () => {
    const quiltMod: ModResourceLike = {
      metadata: {
        quilt: {
          schema_version: 1,
          quilt_loader: {
            group: 'com.example',
            id: 'qmod',
            version: '1.0.0',
            depends: [{ id: 'quilt_loader', versions: '>=0.25.0' }],
            breaks: [{ id: 'badmod', versions: '*' }],
          },
        } as any,
      },
    }
    const qDeps = getModDependencies(quiltMod).quilt!
    const qCompat = getModsCompatiblity(qDeps, { quilt_loader: '0.24.0', badmod: '1.2.3' })
    expect(qCompat).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ modId: 'quilt_loader', compatible: false }),
        expect.objectContaining({ modId: 'badmod', conflict: true, compatible: false }),
      ]),
    )

    const neoMod: ModResourceLike = {
      metadata: {
        neoforge: {
          modid: 'myneo',
          version: '1.0.0',
          loaderVersion: '[21.1,)',
          dependencies: [
            { modId: 'optifine', versionRange: '[*]', mandatory: false, type: 'incompatible' } as any,
          ],
          children: [],
        } as any,
      },
    }
    const nDeps = getModDependencies(neoMod).neoforge!
    const nCompat = getModsCompatiblity(nDeps, { neoforge: '21.1.50', optifine: '1.0' })
    expect(nCompat).toEqual(
      expect.arrayContaining([expect.objectContaining({ modId: 'optifine', conflict: true, compatible: false })]),
    )
  })
})

describe('analyzeClientCrashEvidence', () => {
  it('classifies GPU/OpenGL driver crash, mod conflict, loader mismatch, and shader render conflict', () => {
    expect(
      analyzeClientCrashEvidence({
        hsErrText: '# EXCEPTION_ACCESS_VIOLATION (0xc0000005)\n# Problematic frame:\n# C  [nvoglv64.dll+0x12345]',
      }).category,
    ).toBe('gpu_driver_opengl')

    const conflict = analyzeClientCrashEvidence({
      latestLogText:
        "Incompatible mods found!\nMod 'ImmediatelyFast' (immediatelyfast) 1.3.3 breaks any version of 'memoryleakfix' <=1.1.1",
      installedMods: [{ fileName: 'ImmediatelyFast.jar', modId: 'immediatelyfast' }],
    })
    expect(conflict.category).toBe('mod_conflict')
    expect(conflict.suspectedMods).toEqual(
      expect.arrayContaining([expect.objectContaining({ modId: 'immediatelyfast', fileName: 'ImmediatelyFast.jar' })]),
    )

    expect(
      analyzeClientCrashEvidence({
        latestLogText: "Incompatible mods found!\nMod 'NewMod' (newmod) requires version 0.17.0 or later of 'fabricloader'",
      }).category,
    ).toBe('loader_version_mismatch')

    expect(
      analyzeClientCrashEvidence({
        crashReportText:
          'org.spongepowered.asm.mixin.transformer.throwables.MixinTransformerError: Mixin apply for mod iris failed\nCaused by: java.lang.NoSuchMethodError: me.jellysquid.mods.sodium.client.render.SodiumWorldRenderer',
      }).category,
    ).toBe('shader_render_conflict')
  })
})

describe('client crash tools: batch resource_toggle, game_wait ready/crash, client_diagnose, client_logs_search, mod_inspect', () => {
  it('toggles a batch of mods in one call and renders batch confirmation payload', async () => {
    const disabledCalls: string[][] = []
    const enabledCalls: string[][] = []
    const port = createServiceLauncherPort({
      instances: {
        getSharedInstancesState: async () => ({ path: '/inst', instances: [{ path: '/inst', name: 'Pack' }], all: { '/inst': { name: 'Pack' } } }),
        createInstance: vi.fn(),
      },
      install: { stageInstanceFiles: vi.fn(), getInstanceInstallManifest: vi.fn() } as any,
      modpack: { importModpack: vi.fn() } as any,
      versions: { installInstance: vi.fn(), install: vi.fn() },
      processes: { kill: vi.fn(), getGameProcesses: async () => [] },
      logs: { getLogContent: vi.fn(), getServerLogContent: vi.fn() },
      commands: { dispatch: vi.fn() },
      mods: {
        installToServer: vi.fn(),
        watch: async () => ({
          files: [
            { fileName: 'a.jar', path: '/inst/mods/a.jar' },
            { fileName: 'b.jar', path: '/inst/mods/b.jar' },
            { fileName: 'c.jar.disabled', path: '/inst/mods/c.jar.disabled' },
          ],
        }),
        disable: async ({ files }) => { disabledCalls.push(files) },
        enable: async ({ files }) => { enabledCalls.push(files) },
      },
    })

    const dis = await port.toggleResource!({
      instanceId: asInstanceId('/inst'),
      kind: 'mod',
      names: ['a.jar', 'b.jar', 'missing.jar'],
      action: 'disable',
    })
    expect(dis.ok).toBe(true)
    expect(dis.count).toBe(2)
    expect(dis.notFound).toEqual(['missing.jar'])
    expect(disabledCalls).toEqual([['/inst/mods/a.jar', '/inst/mods/b.jar']])

    const en = await port.toggleResource!({
      instanceId: asInstanceId('/inst'),
      kind: 'mod',
      names: ['c.jar'],
      action: 'enable',
    })
    expect(en.count).toBe(1)
    expect(enabledCalls).toEqual([['/inst/mods/c.jar.disabled']])

    const confirm = describeDynamicToolConfirmation(
      'resource_toggle',
      {
        instanceId: '/inst',
        kind: 'mod',
        names: ['a.jar', 'b.jar', 'c.jar'],
        action: 'disable',
      },
      'medium',
    )
    expect(confirm.title).toBe('Disable 3 mods')
  })

  it('game_wait with waitFor="ready" resolves immediately on minecraft-window-ready and returns crash analysis on exit', async () => {
    const emitter = new EventEmitter()
    const dir = await mkdtemp(join(tmpdir(), 'xmcl-client-wait-'))
    try {
      await mkdir(join(dir, 'logs'), { recursive: true })
      await writeFile(
        join(dir, 'logs', 'latest.log'),
        'java.lang.UnsupportedClassVersionError: compiled by a more recent version of the Java Runtime (class file version 65.0)\n',
      )

      const port = createServiceLauncherPort({
        instances: {
          getSharedInstancesState: async () => ({ path: dir, instances: [{ path: dir, name: 'Pack' }], all: { [dir]: { name: 'Pack' } } }),
          createInstance: vi.fn(),
        },
        install: { stageInstanceFiles: vi.fn(), getInstanceInstallManifest: vi.fn() } as any,
        modpack: { importModpack: vi.fn() } as any,
        versions: { installInstance: vi.fn(), install: vi.fn() },
        processes: {
          kill: vi.fn(),
          getGameProcesses: async () => [{ pid: 101, launchId: 'l-ready', side: 'client', ready: false, options: { gameDirectory: dir } }],
          getGameProcess: async (pid) => ({ pid, launchId: `l-${pid}`, side: 'client', ready: false, options: { gameDirectory: dir } }),
          on: (event, fn) => emitter.on(event, fn),
          removeListener: (event, fn) => emitter.removeListener(event, fn),
        },
        logs: { getLogContent: vi.fn(), getServerLogContent: vi.fn() },
        commands: { dispatch: vi.fn() },
      })

      const readyP = port.waitForGame!({ instanceId: asInstanceId(dir), pid: 101, waitFor: 'ready', timeoutMs: 10_000 })
      setTimeout(() => emitter.emit('minecraft-window-ready', { pid: 101, launchId: 'l-101' }), 20)
      const readyRes = await readyP
      expect(readyRes.status).toBe('ready')
      expect(readyRes.ready).toBe(true)
      expect(readyRes.exited).toBe(false)

      const crashP = port.waitForGame!({ instanceId: asInstanceId(dir), pid: 202, waitFor: 'ready', timeoutMs: 10_000 })
      setTimeout(() => emitter.emit('minecraft-exit', { pid: 202, launchId: 'l-202', code: 1 }), 20)
      const crashRes = await crashP
      expect(crashRes.status).toBe('crashed')
      expect((crashRes.analysis as { category: string }).category).toBe('java_version_mismatch')
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('client_diagnose, client_logs_search (.log.gz), and mod_inspect (depends/breaks) work end-to-end', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'xmcl-client-diag-'))
    try {
      await mkdir(join(dir, 'mods'), { recursive: true })
      await mkdir(join(dir, 'logs'), { recursive: true })
      await mkdir(join(dir, 'crash-reports'), { recursive: true })

      const jarPath = join(dir, 'mods', 'conflict-mod-1.0.0.jar')
      await writeFile(
        jarPath,
        buildStoredZip([
          {
            name: 'fabric.mod.json',
            data: JSON.stringify({
              id: 'conflictmod',
              name: 'Conflict Mod',
              version: '1.0.0',
              depends: { fabricloader: '>=0.16.0' },
              breaks: { sodium: '*' },
            }),
          },
        ]),
      )
      await writeFile(
        join(dir, 'logs', 'latest.log'),
        "Incompatible mods found!\nMod 'Conflict Mod' (conflictmod) 1.0.0 breaks any version of 'sodium'\n",
      )
      await writeFile(
        join(dir, 'logs', '2026-12-12-1.log.gz'),
        gzipSync(Buffer.from('boot\nERROR: OutOfMemoryError\nend\n', 'utf8')),
      )

      const inspected = await inspectModJar(jarPath, 'conflictmod')
      expect(inspected.depends).toEqual({ fabricloader: '>=0.16.0' })
      expect(inspected.breaks).toEqual({ sodium: '*' })

      const port = createServiceLauncherPort({
        instances: {
          getSharedInstancesState: async () => ({
            path: dir,
            instances: [{ path: dir, name: 'Pack', runtime: { minecraft: '1.20.1', fabricLoader: '0.16.10' } }],
            all: { [dir]: { name: 'Pack', runtime: { minecraft: '1.20.1', fabricLoader: '0.16.10' } } },
          }),
          createInstance: vi.fn(),
        },
        install: { stageInstanceFiles: vi.fn(), getInstanceInstallManifest: vi.fn() } as any,
        modpack: { importModpack: vi.fn() } as any,
        versions: { installInstance: vi.fn(), install: vi.fn() },
        processes: { kill: vi.fn(), getGameProcesses: async () => [] },
        logs: {
          getLogContent: vi.fn(),
          getServerLogContent: vi.fn(),
          listLaunches: async () => [{ launchId: 'lc1', side: 'client', version: '1.20.1', state: 'exited', exitCode: 1, startedAt: 1 }],
        },
        commands: { dispatch: vi.fn() },
      })

      const diag = await port.diagnoseClient!({ instanceId: asInstanceId(dir) })
      expect((diag.analysis as { category: string }).category).toBe('mod_conflict')
      expect((diag.modsSummary as { enabledCount: number }).enabledCount).toBe(1)

      const gzSearch = await port.searchClientLogs!({
        instanceId: asInstanceId(dir),
        source: 'rotated',
        query: 'OutOfMemoryError',
      })
      expect((gzSearch.totalMatched as number)).toBe(1)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
