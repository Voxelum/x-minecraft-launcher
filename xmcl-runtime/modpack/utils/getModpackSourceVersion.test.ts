import { describe, expect, it } from 'vitest'
import { getModpackSourceVersion } from './getModpackSourceVersion'

describe('getModpackSourceVersion', () => {
  it('reads the version from CurseForge and MCBBS manifests', () => {
    expect(getModpackSourceVersion({ name: 'Break Out', version: '2.21' })).toBe('2.21')
    expect(getModpackSourceVersion({ manifestType: 'minecraftModpack', name: 'Pack', version: '1.0.0' })).toBe('1.0.0')
  })

  it('falls back to the Modrinth versionId', () => {
    expect(getModpackSourceVersion({ formatVersion: 1, versionId: 'v1.2.3' })).toBe('v1.2.3')
  })

  it('prefers version when a manifest carries both keys', () => {
    expect(getModpackSourceVersion({ version: '2.21', versionId: 'abc-123' })).toBe('2.21')
  })

  it('returns undefined for manifests without a usable version', () => {
    expect(getModpackSourceVersion({ formatVersion: 1, components: [] })).toBeUndefined()
    expect(getModpackSourceVersion({ name: 'Pack' })).toBeUndefined()
    expect(getModpackSourceVersion({ version: '   ' })).toBeUndefined()
    expect(getModpackSourceVersion({ version: 42 })).toBeUndefined()
  })

  it('tolerates non-object manifests', () => {
    expect(getModpackSourceVersion(undefined)).toBeUndefined()
    expect(getModpackSourceVersion(null)).toBeUndefined()
    expect(getModpackSourceVersion('manifest.json')).toBeUndefined()
  })
})
