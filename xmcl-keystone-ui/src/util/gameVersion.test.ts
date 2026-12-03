import { describe, expect, test } from 'vitest'
import { filterMarketGameVersions, getSelectableGameVersionIds, isSelectableGameVersion } from './gameVersion'

describe('gameVersion', () => {
  test('accepts modern release ids including 26.1', () => {
    expect(isSelectableGameVersion('1.21.11')).toBe(true)
    expect(isSelectableGameVersion('26.1')).toBe(true)
  })

  test('rejects snapshots and prereleases', () => {
    expect(isSelectableGameVersion('24w14a')).toBe(false)
    expect(isSelectableGameVersion('1.21-pre1')).toBe(false)
    expect(isSelectableGameVersion('1.21.6-rc1')).toBe(false)
  })

  test('keeps the current release visible even if metadata is stale', () => {
    expect(getSelectableGameVersionIds(['1.21.11', '1.21.10'], '26.1')).toEqual(['26.1', '1.21.11', '1.21.10'])
  })

  test('market version filters combine categories and show all when none are selected', () => {
    const versions = [
      { version: '26.1-pre-1', version_type: 'snapshot' },
      { version: '26.1', version_type: 'release' },
      { version: 'preview', version_type: 'preview' },
      { version: 'b1.7.3', version_type: 'beta' },
      { version: 'a1.2.6', version_type: 'alpha' },
      { version: '0.30', version_type: 'release' },
      { version: '1.5', version_type: 'snapshot' },
    ]
    const filter = (releases: boolean, old: boolean, snapshots: boolean) =>
      filterMarketGameVersions(versions, { releases, old, snapshots }).map(v => v.version)
    expect(filter(true, false, false)).toEqual(['26.1', '1.5'])
    expect(filter(false, true, false)).toEqual(['b1.7.3', 'a1.2.6', '0.30'])
    expect(filter(false, false, true)).toEqual(['26.1-pre-1', 'preview'])
    expect(filter(true, true, false)).toEqual(['26.1', 'b1.7.3', 'a1.2.6', '0.30', '1.5'])
    expect(filter(true, false, true)).toEqual(['26.1-pre-1', '26.1', 'preview', '1.5'])
    expect(filter(false, true, true)).toEqual(['26.1-pre-1', 'preview', 'b1.7.3', 'a1.2.6', '0.30'])
    expect(filter(true, true, true)).toEqual(versions.map(v => v.version))
    expect(filter(false, false, false)).toEqual(versions.map(v => v.version))
  })
})
