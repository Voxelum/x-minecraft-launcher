function tokenizeNeoForgeVersion(version: string) {
  return version.match(/\d+|[a-z]+/gi)?.map(part => /^\d+$/.test(part) ? Number(part) : part.toLowerCase()) ?? []
}

export function compareNeoForgeVersions(left: string, right: string) {
  const leftParts = tokenizeNeoForgeVersion(left)
  const rightParts = tokenizeNeoForgeVersion(right)
  const length = Math.max(leftParts.length, rightParts.length)
  for (let index = 0; index < length; index++) {
    const leftPart = leftParts[index]
    const rightPart = rightParts[index]
    if (leftPart === rightPart) continue
    if (leftPart === undefined) return typeof rightPart === 'string' ? 1 : -1
    if (rightPart === undefined) return typeof leftPart === 'string' ? -1 : 1
    if (typeof leftPart === 'number' && typeof rightPart === 'number') return leftPart - rightPart
    if (typeof leftPart === 'number') return 1
    if (typeof rightPart === 'number') return -1
    return leftPart.localeCompare(rightPart)
  }
  return 0
}

export function sortNeoForgeVersions(versions: readonly string[]) {
  return versions.toSorted((left, right) => compareNeoForgeVersions(right, left))
}

export function getLatestNeoforge(versions: readonly string[]) {
  return sortNeoForgeVersions(versions)[0]
}

export interface LatestLoaderCandidate {
  version: string
  type?: string
  date?: string
}

function numericTokens(version: string) {
  return version.split(/[^0-9]+/).filter((part) => part.length > 0).map((part) => Number(part))
}

function compareNumericVersion(left: string, right: string) {
  const leftParts = numericTokens(left)
  const rightParts = numericTokens(right)
  const length = Math.max(leftParts.length, rightParts.length)
  for (let index = 0; index < length; index++) {
    const delta = (leftParts[index] ?? 0) - (rightParts[index] ?? 0)
    if (delta !== 0) return delta
  }
  return 0
}

function newer(left: LatestLoaderCandidate, right: LatestLoaderCandidate) {
  const leftDate = Date.parse(left.date ?? '')
  const rightDate = Date.parse(right.date ?? '')
  if (!Number.isNaN(leftDate) && !Number.isNaN(rightDate) && leftDate !== rightDate) {
    return leftDate > rightDate ? left : right
  }
  return compareNumericVersion(left.version, right.version) >= 0 ? left : right
}

function newest(versions: readonly LatestLoaderCandidate[]) {
  return versions.reduce<LatestLoaderCandidate | undefined>((best, version) => {
    if (!version.version) return best
    if (!best) return version
    return newer(version, best)
  }, undefined)?.version
}

/**
 * Fabric and Quilt metadata lists are newest-first. The launcher version
 * picker uses that first entry as latest.
 */
export function pickLatestCatalogHead(versions: readonly LatestLoaderCandidate[]) {
  return versions.find((version) => version.version.length > 0)?.version
}

/**
 * Forge "latest" is a version whose type is latest, then recommended, then
 * the newest by date or version number. List order is not trusted: the BMCL
 * Forge list is oldest-first and marks every entry common.
 */
export function pickLatestForge(versions: readonly LatestLoaderCandidate[]) {
  const labeled = versions.filter((version) => version.type === 'latest' && version.version)
  if (labeled.length > 0) return newest(labeled)
  const recommended = versions.filter((version) => version.type === 'recommended' && version.version)
  if (recommended.length > 0) return newest(recommended)
  return newest(versions.filter((version) => version.version.length > 0))
}

/** NeoForge metadata is oldest-first. Latest follows the launcher's NeoForge sort. */
export function pickLatestNeoForge(versions: readonly string[]) {
  return getLatestNeoforge(versions.filter((version) => version.length > 0))
}
