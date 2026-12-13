import { ModFile } from '@/util/mod'
import { ProjectEntry } from '@/util/search'

export type ModVendorFilter = '' | 'modrinth' | 'curseforge' | 'curseforgeOnly' | 'local'

export interface InstalledModVendors {
  hasModrinth: boolean
  hasCurseforge: boolean
}

/**
 * Determine the actual vendor(s) of an installed mod strictly from file-level
 * metadata (`item.installed[*].modrinth` / `item.installed[*].curseforge`).
 *
 * Do NOT read `item.modrinthProjectId` / `item.curseforgeProjectId`, because
 * `useModsSearch` cross-populates those fields via `ProjectMappingService`.
 */
export function getInstalledModVendors(
  item: Pick<ProjectEntry<ModFile>, 'installed'>,
): InstalledModVendors {
  const installed = item.installed ?? []
  const hasModrinth = installed.some((mod) => Boolean(mod.modrinth))
  const hasCurseforge = installed.some((mod) => Boolean(mod.curseforge))
  return { hasModrinth, hasCurseforge }
}

export function matchesModVendorFilter(
  item: Pick<ProjectEntry<ModFile>, 'installed'>,
  vendorFilter: ModVendorFilter,
): boolean {
  if (!vendorFilter) return true
  if (!item.installed || item.installed.length === 0) return false

  const { hasModrinth, hasCurseforge } = getInstalledModVendors(item)

  switch (vendorFilter) {
    case 'modrinth':
      return hasModrinth
    case 'curseforge':
      return hasCurseforge
    case 'curseforgeOnly':
      return hasCurseforge && !hasModrinth
    case 'local':
      return !hasModrinth && !hasCurseforge
    default:
      return true
  }
}
