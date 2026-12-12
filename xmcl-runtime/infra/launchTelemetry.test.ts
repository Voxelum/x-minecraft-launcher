import { describe, expect, it } from 'vitest'
import {
  classifyLaunchAuthType,
  getCountBucket,
  getMinecraftExitTelemetry,
  getMinecraftStartTelemetry,
  inferLoaderFromVersionId,
} from './launchTelemetry'

describe('launch telemetry', () => {
  it('keeps launch lifecycle properties low-cardinality and privacy-safe', () => {
    const input = {
      side: 'client' as const,
      minecraft: '1.21.4',
      fabricLoader: '0.16.10',
      server: { host: 'private.example.com' },
      preExecuteCommand: 'secret-command',
      gameDirectory: 'C:\\Users\\private\\instance',
      env: { ACCESS_TOKEN: 'secret' },
      user: { username: 'private-user', authority: 'https://api.minecraftservices.com' },
    }

    expect(getMinecraftStartTelemetry(input)).toEqual({
      side: 'client',
      minecraft: '1.21.4',
      loader: 'fabric',
      authType: 'microsoft',
      hasServerTarget: true,
      hasPreExecuteCommand: true,
    })

    // Non-standard side or upstreamType values cannot pass raw paths through
    const hostile = getMinecraftStartTelemetry({
      side: 'C:\\Users\\alice\\secret' as any,
      upstreamType: 'https://private.example.com/?token=secret',
      minecraft: '1.21.4',
    })
    expect(hostile.side).toBe('client')
    expect(hostile.upstreamType).toBe('other')
    expect(JSON.stringify(hostile)).not.toContain('alice')
    expect(JSON.stringify(hostile)).not.toContain('secret')
  })

  it('infers mod loader from resolved version id when explicit loader fields are absent', () => {
    expect(getMinecraftStartTelemetry({
      minecraft: '1.20.1',
      version: '1.20.1-forge-47.4.28',
    }).loader).toBe('forge')

    expect(getMinecraftStartTelemetry({
      minecraft: '1.21.1',
      version: '1.21.1-neoforge-21.1.72',
    }).loader).toBe('neoforge')

    expect(getMinecraftStartTelemetry({
      minecraft: '1.21.4',
      version: 'fabric-loader-0.16.10-1.21.4',
    }).loader).toBe('fabric')

    expect(inferLoaderFromVersionId('1.20.1-quilt-0.26.0')).toBe('quilt')
    expect(inferLoaderFromVersionId('1.20.4-OptiFine_HD_U_I7')).toBe('optifine')
    expect(inferLoaderFromVersionId('1.21.4')).toBe('vanilla')
  })

  it('classifies launch auth type without leaking account identifiers or custom URLs', () => {
    expect(classifyLaunchAuthType({ authority: 'x://microsoft' })).toBe('microsoft')
    expect(classifyLaunchAuthType({ authority: 'x://microsoft', isDemo: true })).toBe('microsoft-demo')
    expect(classifyLaunchAuthType({ authority: 'https://api.minecraftservices.com' })).toBe('microsoft')
    expect(classifyLaunchAuthType({ authority: 'https://api.minecraftservices.com', isDemo: true })).toBe('microsoft-demo')
    expect(classifyLaunchAuthType({ authority: 'offline' })).toBe('offline')
    expect(classifyLaunchAuthType({ authority: 'x://dev' })).toBe('offline')
    expect(classifyLaunchAuthType({ authority: 'https://authserver.ely.by/api/authlib-injector' })).toBe('elyby')
    expect(classifyLaunchAuthType({ authority: 'https://littleskin.cn/api/yggdrasil' })).toBe('littleskin')
    expect(classifyLaunchAuthType({ authority: 'https://private-yggdrasil.example.com' })).toBe('custom')
    expect(classifyLaunchAuthType(undefined)).toBe('unknown')
  })

  it('buckets counts safely', () => {
    expect(getCountBucket(0)).toBe('0')
    expect(getCountBucket(1)).toBe('1')
    expect(getCountBucket(4)).toBe('2-5')
    expect(getCountBucket(10)).toBe('6-15')
    expect(getCountBucket(20)).toBe('16+')
  })

  it('classifies game exits without attaching crash reports', () => {
    expect(getMinecraftExitTelemetry({ code: 1, crashReport: 'sensitive report' })).toEqual({
      outcome: 'crash',
      exitCode: 1,
      signal: 'none',
      hasCrashReport: true,
    })
  })
})
