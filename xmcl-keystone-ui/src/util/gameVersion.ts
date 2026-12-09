export function isSelectableGameVersion(version: string) {
  return !version.includes('-') && /^\d+(\.\d+)*$/.test(version)
}

export function getSelectableGameVersionIds(versions: string[], current?: string) {
  const result = versions.filter(isSelectableGameVersion)
  if (current && isSelectableGameVersion(current) && !result.includes(current)) {
    result.unshift(current)
  }
  return result
}

export function filterMarketGameVersions<T extends { version: string; version_type: string }>(
  versions: T[],
  filters: { releases: boolean; old: boolean; snapshots: boolean },
) {
  if (!filters.releases && !filters.old && !filters.snapshots) return versions

  return versions.filter(({ version, version_type }) => {
    if (version_type === 'alpha' || version_type === 'beta') return filters.old
    // Modrinth labels some numeric releases, such as 1.5, as snapshots.
    if (
      version_type === 'preview' ||
      (version_type === 'snapshot' && !isSelectableGameVersion(version))
    )
      return filters.snapshots
    if (/^0(?:\.|$)/.test(version)) return filters.old
    return filters.releases
  })
}
