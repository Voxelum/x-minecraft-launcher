import { describe, expect, it } from 'vitest'
import { getQuickPlayMinorVersion, supportsQuickPlay } from './quickPlay'

describe('quick play version gate', () => {
  it('extracts the minor version from release and modded version ids', () => {
    expect(getQuickPlayMinorVersion('1.20.1')).toBe(20)
    expect(getQuickPlayMinorVersion('1.20')).toBe(20)
    expect(getQuickPlayMinorVersion('1.20.1-forge-47.2.0')).toBe(20)
    expect(getQuickPlayMinorVersion('1.21.4-neoforge-21.4.0')).toBe(21)
  })

  it('treats unknown versions as unsupported', () => {
    expect(getQuickPlayMinorVersion(undefined)).toBeUndefined()
    expect(getQuickPlayMinorVersion('')).toBeUndefined()
    expect(getQuickPlayMinorVersion('latest')).toBeUndefined()
    expect(supportsQuickPlay(undefined)).toBe(false)
    expect(supportsQuickPlay('latest')).toBe(false)
  })

  it('requires 1.20 or newer', () => {
    expect(supportsQuickPlay('1.19.4')).toBe(false)
    expect(supportsQuickPlay('1.20')).toBe(true)
    expect(supportsQuickPlay('1.20.1')).toBe(true)
    expect(supportsQuickPlay('1.21.1')).toBe(true)
    expect(supportsQuickPlay('1.20-pre1')).toBe(true)
    expect(supportsQuickPlay('1.20-rc1')).toBe(true)
  })

  it('supports Mojang snapshots from 23w14a onward', () => {
    expect(supportsQuickPlay('23w13a')).toBe(false)
    expect(supportsQuickPlay('22w46a')).toBe(false)
    expect(supportsQuickPlay('23w14a')).toBe(true)
    expect(supportsQuickPlay('23w31a')).toBe(true)
    expect(supportsQuickPlay('25w02a')).toBe(true)
  })

  it('treats a major version above 1 as newer than any 1.x release', () => {
    expect(getQuickPlayMinorVersion('2.0')).toBe(Number.MAX_SAFE_INTEGER)
    expect(supportsQuickPlay('2.0')).toBe(true)
    expect(supportsQuickPlay('26.1')).toBe(true)
  })
})
