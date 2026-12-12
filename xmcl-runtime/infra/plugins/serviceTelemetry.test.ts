import { describe, expect, it } from 'vitest'
import { AUTHORITY_MICROSOFT, MarketType } from '@xmcl/runtime-api'
import { extractServiceCallTelemetry } from './serviceTelemetry'

describe('extractServiceCallTelemetry', () => {
  const deviceId = 'device-test-1'

  it('extracts structured dimensions for VersionInstallService.install and sanitizes untrusted strings', () => {
    const extracted = extractServiceCallTelemetry(
      'VersionInstallService',
      'install',
      [
        {
          type: 'instance',
          instancePath: '/Users/test/instances/pack',
          runtime: { minecraft: '1.21.1', neoForged: '21.1.72' },
        },
      ],
      undefined,
      deviceId,
    )
    expect(extracted.install?.kind).toBe('version')
    expect(extracted.install?.properties).toMatchObject({
      kind: 'version',
      requestType: 'instance',
      loader: 'neoforge',
      minecraft: '1.21.1',
    })
    expect(extracted.install?.properties.instanceKey).toMatch(/^[0-9a-f]{16}$/)
    expect(JSON.stringify(extracted)).not.toContain('/Users/test')

    const malicious = extractServiceCallTelemetry(
      'VersionInstallService',
      'install',
      [
        {
          type: 'java',
          vendor: 'https://evil.local/jdk?secret=1',
          runtime: { minecraft: 'https://private.example.com/pack?token=abc' },
        },
      ],
      undefined,
      deviceId,
    )
    expect(malicious.install?.properties.javaVendor).toBe('other')
    expect(malicious.install?.properties.minecraft).toBe('custom')
    expect(JSON.stringify(malicious)).not.toContain('secret')
    expect(JSON.stringify(malicious)).not.toContain('token')
  })

  it('distinguishes modpack files vs single mod installs in InstanceInstallService.installInstanceFiles', () => {
    const modInstall = extractServiceCallTelemetry(
      'InstanceInstallService',
      'installInstanceFiles',
      [
        {
          path: '/instances/a',
          oldFiles: [],
          files: [{ path: 'mods/sodium.jar', modrinth: { projectId: 'AANobbMI', versionId: 'v1' } }],
        },
      ],
      undefined,
      deviceId,
    )
    expect(modInstall.install?.kind).toBe('resource-mods')
    expect(modInstall.install?.properties).toMatchObject({
      domain: 'mods',
      source: 'modrinth',
      fileCountBucket: '1',
    })

    const ftbInstall = extractServiceCallTelemetry(
      'InstanceInstallService',
      'installInstanceFiles',
      [
        {
          path: '/instances/ftb',
          upstream: { type: 'ftb-modpack', id: 100, versionId: 200 },
          files: Array.from({ length: 120 }, (_, i) => ({ path: `mods/mod-${i}.jar` })),
        },
      ],
      undefined,
      deviceId,
    )
    expect(ftbInstall.install?.kind).toBe('modpack-files')
    expect(ftbInstall.install?.properties).toMatchObject({
      upstreamType: 'ftb-modpack',
      source: 'ftb-modpack',
      fileCountBucket: '51-200',
    })
  })

  it('does not treat resolveFromMarket preparation calls as install-operation', () => {
    const prep = extractServiceCallTelemetry(
      'InstanceModsService',
      'resolveFromMarket',
      [{ market: MarketType.Modrinth, instancePath: '/instances/a' }],
      [],
      deviceId,
    )
    expect(prep.install).toBeUndefined()
  })

  it('marks resumeInstanceInstall logical failure when InstallFileError[] is returned', () => {
    const extracted = extractServiceCallTelemetry(
      'InstanceInstallService',
      'resumeInstanceInstall',
      ['/instances/pack'],
      [{ name: 'ChecksumNotMatchError', file: { path: 'mods/a.jar' }, expect: 'a', actual: 'b' }],
      deviceId,
    )
    expect(extracted.install?.logicalSuccess).toBe(false)
    expect(extracted.install?.logicalFailureCategory).toBe('checksum')
    expect(extracted.install?.measurements).toEqual({ fileErrorCount: 1 })
  })

  it('tracks ModpackService.installModapckFromMarket and openModpack logical error states', () => {
    const download = extractServiceCallTelemetry(
      'ModpackService',
      'installModapckFromMarket',
      [{ market: MarketType.Modrinth, version: { versionId: 'v1' } }],
      ['/modpacks/pack.mrpack'],
      deviceId,
    )
    expect(download.install?.kind).toBe('modpack-download')
    expect(download.install?.properties.source).toBe('modrinth')

    const cfDownload = extractServiceCallTelemetry(
      'ModpackService',
      'installModapckFromMarket',
      [{ market: MarketType.CurseForge, file: { fileId: 123 } }],
      ['/modpacks/pack.zip'],
      deviceId,
    )
    expect(cfDownload.install?.properties.source).toBe('curseforge')

    const badOpen = extractServiceCallTelemetry(
      'ModpackService',
      'openModpack',
      ['C:\\Users\\secret\\pack.mrpack'],
      { error: { name: 'ModpackException' } },
      deviceId,
    )
    expect(badOpen.install?.kind).toBe('modpack-open')
    expect(badOpen.install?.properties).toMatchObject({ source: 'local', extension: 'mrpack' })
    expect(badOpen.install?.logicalSuccess).toBe(false)
    expect(badOpen.install?.logicalFailureCategory).toBe('modpack-invalid')
    expect(JSON.stringify(badOpen)).not.toContain('secret')
  })

  it('extracts login outcome metadata for production x://microsoft authority including demo vs licensed', () => {
    const msDemo = extractServiceCallTelemetry(
      'UserService',
      'login',
      [{ authority: AUTHORITY_MICROSOFT }],
      { id: 'u1', username: 'user', selectedProfile: '', profiles: {} },
      deviceId,
    )
    expect(msDemo.loginOutcome).toEqual({ authService: 'microsoft', isDemo: true })

    const msLicensed = extractServiceCallTelemetry(
      'UserService',
      'login',
      [{ authority: AUTHORITY_MICROSOFT }],
      { id: 'u1', username: 'user', selectedProfile: 'p1', profiles: { p1: { id: 'p1', name: 'Steve' } } },
      deviceId,
    )
    expect(msLicensed.loginOutcome).toEqual({ authService: 'microsoft', isDemo: false })

    const offline = extractServiceCallTelemetry(
      'UserService',
      'login',
      [{ authority: 'offline' }],
      { id: 'u2', username: 'Steve', selectedProfile: 'p1', profiles: { p1: {} } },
      deviceId,
    )
    expect(offline.loginOutcome).toEqual({ authService: 'offline', isDemo: false })
  })

  it('extracts LaunchService and BedrockService launch failure metadata', () => {
    const javaFail = extractServiceCallTelemetry(
      'LaunchService',
      'launch',
      [{ side: 'client', version: '1.20.1-forge-47.4.0', gameDirectory: '/instances/a', operationId: '0123456789abcdef0123456789abcdef' }],
      undefined,
      deviceId,
    )
    expect(javaFail.launchFailure).toMatchObject({
      edition: 'java',
      side: 'client',
      loader: 'forge',
      operationId: '0123456789abcdef0123456789abcdef',
    })
    expect(javaFail.launchFailure?.instanceKey).toMatch(/^[0-9a-f]{16}$/)

    const bedrockFail = extractServiceCallTelemetry('BedrockService', 'launch', [], undefined, deviceId)
    expect(bedrockFail.launchFailure).toEqual({ edition: 'bedrock', side: 'client' })
  })
})
