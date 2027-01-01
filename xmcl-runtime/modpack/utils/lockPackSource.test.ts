import { describe, expect, it } from 'vitest'
import { findPackManifestEntry, getLockZipPath, getPackManifestName } from './lockPackSource'

describe('getLockZipPath', () => {
  it('extracts the cached archive path from a lock file', () => {
    const lock = {
      version: 1,
      files: [
        {
          path: 'config/a.toml',
          downloads: [
            'zip:////home/user/.minecraftx/modpacks/Pack 1.0.zip?entry=overrides%2Fconfig%2Fa.toml',
            'zip://bc2f74be2e343d656909a7fada9adb027c6c1f87/overrides/config/a.toml',
          ],
        },
      ],
    }
    expect(getLockZipPath(lock)).toBe('/home/user/.minecraftx/modpacks/Pack 1.0.zip')
  })

  it('accepts Windows absolute paths', () => {
    const lock = { files: [{ downloads: ['zip:///C:/Games/Pack.zip?entry=overrides%2Fmods%2Fa.jar'] }] }
    expect(getLockZipPath(lock)).toBe('C:/Games/Pack.zip')
  })

  it('skips locks without a zip-backed download', () => {
    expect(getLockZipPath(undefined)).toBeUndefined()
    expect(getLockZipPath({})).toBeUndefined()
    expect(getLockZipPath({ files: [] })).toBeUndefined()
    expect(getLockZipPath({ files: [{ downloads: ['https://example.com/a.jar'] }] })).toBeUndefined()
    expect(getLockZipPath({ files: [{ downloads: ['zip://abc123/overrides/mods/a.jar'] }] })).toBeUndefined()
  })
})

describe('findPackManifestEntry', () => {
  it('prefers the standard root-level manifests', () => {
    expect(findPackManifestEntry(['overrides/x.txt', 'manifest.json'])).toBe('manifest.json')
    expect(findPackManifestEntry(['modrinth.index.json', 'manifest.json'])).toBe('manifest.json')
  })

  it('falls back to subfolder manifests', () => {
    expect(findPackManifestEntry(['pack/manifest.json'])).toBe('pack/manifest.json')
    expect(findPackManifestEntry(['nested/modrinth.index.json'])).toBe('nested/modrinth.index.json')
  })

  it('returns undefined without a manifest', () => {
    expect(findPackManifestEntry(['instance.cfg', 'mmc-pack.json'])).toBeUndefined()
    expect(findPackManifestEntry([])).toBeUndefined()
  })
})

describe('getPackManifestName', () => {
  it('reads the trimmed manifest name', () => {
    expect(getPackManifestName({ name: ' Break Out ' })).toBe('Break Out')
  })

  it('returns undefined for missing or blank names', () => {
    expect(getPackManifestName({})).toBeUndefined()
    expect(getPackManifestName({ name: '  ' })).toBeUndefined()
    expect(getPackManifestName({ name: 42 })).toBeUndefined()
    expect(getPackManifestName(undefined)).toBeUndefined()
  })
})
