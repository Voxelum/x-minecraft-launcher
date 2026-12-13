import { describe, expect, it } from 'vitest'
import { getInstalledModVendors, matchesModVendorFilter } from './modVendorFilter'
import { ModFile } from './mod'
import { ProjectEntry } from './search'

function makeModFile(overrides: Partial<ModFile> = {}): ModFile {
  return {
    path: '/mods/example.jar',
    version: '1.0.0',
    modId: 'example',
    name: 'Example',
    fileName: 'example.jar',
    mtime: 1000,
    size: 1024,
    hash: 'abc',
    enabled: true,
    modLoaders: ['fabric'],
    dependencies: [],
    tags: [],
    ...overrides,
  } as ModFile
}

function makeProjectEntry(
  installed: ModFile[],
  extra: Partial<ProjectEntry<ModFile>> = {},
): ProjectEntry<ModFile> {
  return {
    id: 'example',
    title: 'Example',
    description: '',
    author: 'author',
    icon: '',
    installed,
    ...extra,
  } as ProjectEntry<ModFile>
}

describe('modVendorFilter', () => {
  const modrinthOnly = makeProjectEntry([
    makeModFile({ modrinth: { projectId: 'mr-1', versionId: 'v1' } }),
  ])
  const curseforgeOnly = makeProjectEntry([
    makeModFile({ curseforge: { projectId: 12345, fileId: 67890 } }),
  ])
  const bothVendors = makeProjectEntry([
    makeModFile({
      modrinth: { projectId: 'mr-2', versionId: 'v2' },
      curseforge: { projectId: 23456, fileId: 78901 },
    }),
  ])
  const localOnly = makeProjectEntry([makeModFile()])
  const crossMappedCurseforge = makeProjectEntry(
    [makeModFile({ curseforge: { projectId: 34567, fileId: 89012 } })],
    {
      // Cross-populated by ProjectMappingService in useModsSearch; must NOT pollute vendor detection!
      modrinthProjectId: 'mr-mapped',
      curseforgeProjectId: 34567,
    },
  )
  const crossMappedLocal = makeProjectEntry([makeModFile()], {
    modrinthProjectId: 'mr-mapped-local',
    curseforgeProjectId: 99999,
  })
  const multiFileMixed = makeProjectEntry([
    makeModFile({ modrinth: { projectId: 'mr-3', versionId: 'v3' } }),
    makeModFile({ curseforge: { projectId: 45678, fileId: 90123 } }),
  ])

  it('extracts vendors strictly from file-level metadata', () => {
    expect(getInstalledModVendors(modrinthOnly)).toEqual({ hasModrinth: true, hasCurseforge: false })
    expect(getInstalledModVendors(curseforgeOnly)).toEqual({ hasModrinth: false, hasCurseforge: true })
    expect(getInstalledModVendors(bothVendors)).toEqual({ hasModrinth: true, hasCurseforge: true })
    expect(getInstalledModVendors(localOnly)).toEqual({ hasModrinth: false, hasCurseforge: false })
    expect(getInstalledModVendors(crossMappedCurseforge)).toEqual({ hasModrinth: false, hasCurseforge: true })
    expect(getInstalledModVendors(crossMappedLocal)).toEqual({ hasModrinth: false, hasCurseforge: false })
    expect(getInstalledModVendors(multiFileMixed)).toEqual({ hasModrinth: true, hasCurseforge: true })
  })

  it('matches all items when vendorFilter is empty', () => {
    for (const item of [modrinthOnly, curseforgeOnly, bothVendors, localOnly, crossMappedCurseforge]) {
      expect(matchesModVendorFilter(item, '')).toBe(true)
    }
  })

  it('filters by modrinth', () => {
    expect(matchesModVendorFilter(modrinthOnly, 'modrinth')).toBe(true)
    expect(matchesModVendorFilter(bothVendors, 'modrinth')).toBe(true)
    expect(matchesModVendorFilter(multiFileMixed, 'modrinth')).toBe(true)
    expect(matchesModVendorFilter(curseforgeOnly, 'modrinth')).toBe(false)
    expect(matchesModVendorFilter(localOnly, 'modrinth')).toBe(false)
    expect(matchesModVendorFilter(crossMappedCurseforge, 'modrinth')).toBe(false)
    expect(matchesModVendorFilter(crossMappedLocal, 'modrinth')).toBe(false)
  })

  it('filters by curseforge', () => {
    expect(matchesModVendorFilter(curseforgeOnly, 'curseforge')).toBe(true)
    expect(matchesModVendorFilter(bothVendors, 'curseforge')).toBe(true)
    expect(matchesModVendorFilter(crossMappedCurseforge, 'curseforge')).toBe(true)
    expect(matchesModVendorFilter(modrinthOnly, 'curseforge')).toBe(false)
    expect(matchesModVendorFilter(localOnly, 'curseforge')).toBe(false)
    expect(matchesModVendorFilter(crossMappedLocal, 'curseforge')).toBe(false)
  })

  it('filters by curseforgeOnly (excludes dual-vendor mods, unaffected by ProjectMappingService)', () => {
    expect(matchesModVendorFilter(curseforgeOnly, 'curseforgeOnly')).toBe(true)
    expect(matchesModVendorFilter(crossMappedCurseforge, 'curseforgeOnly')).toBe(true)
    expect(matchesModVendorFilter(bothVendors, 'curseforgeOnly')).toBe(false)
    expect(matchesModVendorFilter(multiFileMixed, 'curseforgeOnly')).toBe(false)
    expect(matchesModVendorFilter(modrinthOnly, 'curseforgeOnly')).toBe(false)
    expect(matchesModVendorFilter(localOnly, 'curseforgeOnly')).toBe(false)
  })

  it('filters by local (unknown source)', () => {
    expect(matchesModVendorFilter(localOnly, 'local')).toBe(true)
    expect(matchesModVendorFilter(crossMappedLocal, 'local')).toBe(true)
    expect(matchesModVendorFilter(modrinthOnly, 'local')).toBe(false)
    expect(matchesModVendorFilter(curseforgeOnly, 'local')).toBe(false)
    expect(matchesModVendorFilter(bothVendors, 'local')).toBe(false)
  })

  it('returns false for uninstalled entries when a vendor filter is active', () => {
    const uninstalled = makeProjectEntry([])
    expect(matchesModVendorFilter(uninstalled, '')).toBe(true)
    expect(matchesModVendorFilter(uninstalled, 'modrinth')).toBe(false)
    expect(matchesModVendorFilter(uninstalled, 'curseforge')).toBe(false)
    expect(matchesModVendorFilter(uninstalled, 'curseforgeOnly')).toBe(false)
    expect(matchesModVendorFilter(uninstalled, 'local')).toBe(false)
  })
})
