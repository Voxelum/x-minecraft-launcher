import { describe, expect, it, vi } from 'vitest'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import {
  analyzeServerCrashEvidence,
  inspectModJar,
  listLocalServerCrashFiles,
  parseServerPropertiesPort,
  readTailLinesFromFile,
  searchLinesInFile,
} from './serverCrashDiagnosis'
import { createServiceLauncherPort } from './servicePort'
import { asInstanceId, asVirtualPath } from '@xmcl/runtime-api'
import { grepVirtualFiles, readVirtualFileTail } from './vfs'

/**
 * Minimal uncompressed ZIP builder for testing JAR inspection without external deps.
 */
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
    localHeader.writeUInt16LE(0, 6)
    localHeader.writeUInt16LE(0, 8) // method: store
    localHeader.writeUInt32LE(dataBuf.length, 18)
    localHeader.writeUInt32LE(dataBuf.length, 22)
    localHeader.writeUInt16LE(nameBuf.length, 26)
    localHeader.writeUInt16LE(0, 28)

    localChunks.push(localHeader, nameBuf, dataBuf)

    const cdHeader = Buffer.alloc(46)
    cdHeader.writeUInt32LE(0x02014b50, 0)
    cdHeader.writeUInt16LE(20, 4)
    cdHeader.writeUInt16LE(20, 6)
    cdHeader.writeUInt16LE(0, 8)
    cdHeader.writeUInt16LE(0, 10)
    cdHeader.writeUInt32LE(dataBuf.length, 20)
    cdHeader.writeUInt32LE(dataBuf.length, 24)
    cdHeader.writeUInt16LE(nameBuf.length, 28)
    cdHeader.writeUInt16LE(0, 30)
    cdHeader.writeUInt16LE(0, 32)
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
  eocd.writeUInt16LE(0, 20)

  return Buffer.concat([...localChunks, cdBuf, eocd])
}

describe('analyzeServerCrashEvidence', () => {
  it('detects client-only mod crash and maps mixin/modId to deployed JAR', () => {
    const analysis = analyzeServerCrashEvidence({
      crashReportName: 'crash-2026-12-13_01.00.00-server.txt',
      crashReportText: [
        '---- Minecraft Crash Report ----',
        'java.lang.RuntimeException: Mixin apply for mod iris failed',
        'Caused by: java.lang.NoClassDefFoundError: net/minecraft/client/renderer/GameRenderer',
        '  at net.irisshaders.iris.mixin.MixinGameRenderer.inject(MixinGameRenderer.java:42)',
      ].join('\n'),
      deployedMods: [
        { fileName: 'iris-1.7.0.jar', modId: 'iris', clientOnlySuspect: true, mixins: ['mixins.iris.json'] },
        { fileName: 'lithium-0.11.2.jar', modId: 'lithium', clientOnlySuspect: false, mixins: ['lithium.mixins.json'] },
      ],
    })
    expect(analysis.crashed).toBe(true)
    expect(analysis.category).toBe('client_only_mod')
    expect(analysis.suspectedMods).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ modId: 'iris', fileName: 'iris-1.7.0.jar', confidence: 'high' }),
      ]),
    )
    expect(analysis.keyStackFrames.length).toBeGreaterThan(0)
  })

  it('detects OOM kill (exitCode 137) and Java version mismatch', () => {
    const oom = analyzeServerCrashEvidence({
      consoleText: '[Server thread/INFO]: Preparing spawn area: 64%',
      exitCode: 137,
      oomKilled: true,
    })
    expect(oom.crashed).toBe(true)
    expect(oom.category).toBe('oom_killed')

    const java = analyzeServerCrashEvidence({
      latestLogText: 'java.lang.UnsupportedClassVersionError: net/minecraft/bundler/Main has been compiled by a more recent version of the Java Runtime (class file version 65.0)',
    })
    expect(java.crashed).toBe(true)
    expect(java.category).toBe('java_version_mismatch')
  })

  it('detects corrupt config and extracts referenced config file path', () => {
    const analysis = analyzeServerCrashEvidence({
      latestLogText:
        'com.electronwill.nightconfig.core.io.ParsingException: Failed loading config file config/create-server.toml at line 12',
    })
    expect(analysis.crashed).toBe(true)
    expect(analysis.category).toBe('corrupt_config')
    expect(analysis.referencedConfigs).toContain('config/create-server.toml')
  })

  it('detects ticking entity and recommends world backup', () => {
    const analysis = analyzeServerCrashEvidence({
      crashReportText: 'Description: Ticking entity\njava.lang.NullPointerException: Cannot invoke ...',
    })
    expect(analysis.category).toBe('ticking_entity')
    expect(analysis.recommendedActions[0]).toContain('server_world_backup')
  })
})

describe('streaming large log tail, .gz search, JAR inspection, and VFS fixes', () => {
  it('reads tail and searches >2 MiB plain logs and .log.gz rotated logs', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'xmcl-crash-diag-'))
    try {
      const serverLogs = join(dir, 'server', 'logs')
      await mkdir(serverLogs, { recursive: true })

      // Create >2.2 MiB debug.log
      const bigLines = Array.from({ length: 30_000 }, (_, i) =>
        i === 25_000
          ? `[01:12:33] [Server thread/ERROR]: Caused by: java.lang.NoClassDefFoundError: net/minecraft/client/Minecraft`
          : `[01:12:00] [Server thread/DEBUG]: normal log padding line number ${i} with extra filler text to exceed 2MiB`,
      )
      const bigLogPath = join(serverLogs, 'debug.log')
      await writeFile(bigLogPath, bigLines.join('\n'), 'utf8')

      // Tail read via serverCrashDiagnosis & VFS readVirtualFileTail succeeds on >2 MiB
      const tailed = await readTailLinesFromFile(bigLogPath, 20)
      expect(tailed.lines.length).toBe(20)
      expect(tailed.truncated).toBe(true)

      const vfsTail = await readVirtualFileTail(
        {
          instanceRoot: dir,
          instanceId: asInstanceId(dir),
          virtualPath: asVirtualPath('server/logs/debug.log'),
          changesRoot: join(dir, '.changes'),
        },
        10,
      )
      expect(vfsTail.ok).toBe(true)
      if (vfsTail.ok) {
        expect(vfsTail.data.content.split('\n').length).toBeLessThanOrEqual(10)
        expect(vfsTail.data.truncated).toBe(true)
      }

      // Streaming grep finds the error at line 25001
      const found = await searchLinesInFile({
        filePath: bigLogPath,
        displayPath: 'server/logs/debug.log',
        expression: /NoClassDefFoundError/i,
        contextLines: 1,
      })
      expect(found.totalMatched).toBe(1)
      expect(found.matches[0]?.line).toBe(25_001)
      expect(found.matches[0]?.contextBefore?.length).toBe(1)
      expect(found.matches[0]?.contextAfter?.length).toBe(1)

      // VFS grepVirtualFiles now scans >512 KiB logs (up to 8 MiB)
      const vfsGrep = await grepVirtualFiles({
        instanceRoot: dir,
        pattern: 'NoClassDefFoundError',
        path: asVirtualPath('server/logs'),
      })
      expect(vfsGrep.ok).toBe(true)
      if (vfsGrep.ok) {
        expect(vfsGrep.data.matches.length).toBe(1)
        expect(vfsGrep.data.matches[0]?.line).toBe(25_001)
      }

      // Rotated .log.gz search works
      const gzPath = join(serverLogs, '2026-12-12-1.log.gz')
      await writeFile(gzPath, gzipSync(Buffer.from('line 1\nFATAL: OutOfMemoryError\nline 3\n', 'utf8')))
      const gzSearch = await searchLinesInFile({
        filePath: gzPath,
        displayPath: 'server/logs/2026-12-12-1.log.gz',
        expression: /OutOfMemoryError/,
      })
      expect(gzSearch.totalMatched).toBe(1)
      expect(gzSearch.matches[0]?.line).toBe(2)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('inspects mod JAR metadata, client-only status, mixins, and class reverse lookup', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'xmcl-jar-inspect-'))
    try {
      const jarPath = join(dir, 'iris-1.7.0.jar')
      const zip = buildStoredZip([
        {
          name: 'fabric.mod.json',
          data: JSON.stringify({
            id: 'iris',
            name: 'Iris Shaders',
            version: '1.7.0',
            environment: 'client',
            mixins: ['mixins.iris.json'],
          }),
        },
        {
          name: 'net/irisshaders/iris/Iris.class',
          data: Buffer.from([0xca, 0xfe, 0xba, 0xbe]),
        },
      ])
      await writeFile(jarPath, zip)

      const inspected = await inspectModJar(jarPath, 'net.irisshaders.iris.Iris')
      expect(inspected.modId).toBe('iris')
      expect(inspected.loader).toBe('fabric')
      expect(inspected.declaredSide).toBe('client')
      expect(inspected.clientOnlySuspect).toBe(true)
      expect(inspected.mixins).toContain('mixins.iris.json')
      expect(inspected.matchedEntries).toEqual(
        expect.arrayContaining(['net/irisshaders/iris/Iris.class']),
      )
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('runs end-to-end diagnoseServer, backupServerWorld, and vfsRm on binary server/mods JARs', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'xmcl-srv-port-'))
    try {
      await mkdir(join(dir, 'server', 'mods'), { recursive: true })
      await mkdir(join(dir, 'server', 'logs'), { recursive: true })
      await mkdir(join(dir, 'server', 'crash-reports'), { recursive: true })
      await mkdir(join(dir, 'server', 'world'), { recursive: true })
      await writeFile(join(dir, 'server', 'server.properties'), 'server-port=25577\nlevel-name=world\n')
      await writeFile(join(dir, 'server', 'world', 'level.dat'), Buffer.from('fake-level-data'))
      await writeFile(
        join(dir, 'server', 'crash-reports', 'crash-2026-12-13-server.txt'),
        '---- Minecraft Crash Report ----\njava.lang.NoClassDefFoundError: net/minecraft/client/Minecraft\nfrom mod iris\n',
      )
      await writeFile(
        join(dir, 'server', 'logs', 'latest.log'),
        '[01:00:00] [Server thread/ERROR]: Encountered an unexpected exception\n',
      )
      const clientJar = buildStoredZip([
        {
          name: 'fabric.mod.json',
          data: JSON.stringify({ id: 'iris', name: 'Iris', environment: 'client' }),
        },
      ])
      await writeFile(join(dir, 'server', 'mods', 'iris-1.7.0.jar'), clientJar)

      const port = createServiceLauncherPort({
        instances: {
          getSharedInstancesState: async () => ({
            path: dir,
            instances: [{ path: dir, name: 'TestPack', runtime: { minecraft: '1.20.1', fabricLoader: '0.16.10' } }],
            all: { [dir]: { name: 'TestPack', runtime: { minecraft: '1.20.1', fabricLoader: '0.16.10' } } },
          }),
          createInstance: vi.fn(),
        },
        install: {
          stageInstanceFiles: vi.fn(),
          getInstanceInstallManifest: vi.fn(),
          installInstanceFiles: vi.fn(),
        } as unknown as Parameters<typeof createServiceLauncherPort>[0]['install'],
        modpack: {
          importModpack: vi.fn(),
        } as unknown as Parameters<typeof createServiceLauncherPort>[0]['modpack'],
        versions: {
          installInstance: vi.fn(),
          install: vi.fn(),
          diagnose: vi.fn().mockResolvedValue({}),
        },
        localVersions: {
          getLocalVersions: async () => ({
            local: [],
            server: [{ id: '1.20.1-fabric0.16.10' }],
          }),
        },
        processes: {
          kill: vi.fn(),
          getGameProcesses: async () => [],
        },
        logs: {
          getLogContent: vi.fn(),
          getServerLogContent: vi.fn(),
          listLaunches: async () => [{ launchId: 'l1', side: 'server', version: '1.20.1', state: 'exited', exitCode: 1, startedAt: 1 }],
        },
        commands: { dispatch: vi.fn() },
        options: {
          getGameOptions: vi.fn(),
          getShaderOptions: vi.fn(),
          getEULA: async () => true,
        },
      })

      expect(parseServerPropertiesPort('server-port=25577')).toBe(25577)
      const crashFiles = await listLocalServerCrashFiles(join(dir, 'server'))
      expect(crashFiles.crashReports.length).toBe(1)

      const diag = await port.diagnoseServer!({ instanceId: asInstanceId(dir), target: 'local' })
      expect((diag.analysis as { category: string }).category).toBe('client_only_mod')
      expect((diag.serverModsSummary as { clientOnlySuspects: unknown[] }).clientOnlySuspects.length).toBe(1)

      // World backup succeeds and produces a non-empty .tar.gz
      const backup = await port.backupServerWorld!({ instanceId: asInstanceId(dir), label: 'test' })
      expect(backup.ok).toBe(true)
      expect(backup.backupPath).toMatch(/^server\/backups\/world-.*-test\.tar\.gz$/)
      expect(backup.sizeBytes).toBeGreaterThan(0)

      // Binary JAR removal under server/mods succeeds without UTF-8/2MiB crash
      const rmRes = await port.vfsRm!({
        instanceId: asInstanceId(dir),
        path: 'server/mods/iris-1.7.0.jar',
        changesRoot: join(dir, '.changes'),
      })
      expect(rmRes.deleted).toBe(true)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
